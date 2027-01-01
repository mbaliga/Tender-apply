// The whole way a tender goes, without the screens. Every company, tender, key and number here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { unzipSync, strFromU8 } from 'fflate';
import { Desk } from '../src/desk.js';
import { Store, memoryStorage, safeName } from '../src/store.js';
import { ask, verified, mostCents, MODELS, AiError } from '../src/ai.js';
import { pdf, docx, p } from './helpers.js';

const now = () => new Date(2026, 11, 30, 10);
const KEY = '2026exmp0000011';
const alert = 'Tender ID: 2026_EXMP_000001_1\nTender Title: Annual maintenance of street lighting\nOrganisation: Example Municipal Corporation\nLocation: Hyderabad\nTender Value: 12,50,000\nClosing Date: 20-Jan-2027 06:00 PM';
const file = (s) => new TextEncoder().encode(s);
const make = async (tools = {}, storage = memoryStorage()) => { const d = new Desk(await new Store(storage, now).open(), { pdfjs, ...tools }, now); return d; };
const document = () => pdf(['Earnest Money Deposit Rs. 25,000. EPF registration is a must.'], ['The bidder must have 3 years of experience.', 'Average annual turnover of Rs. 10 lakh.']);
const facts = { name: 'Example Works', pan: 'ABCDE1234F', gstin: '', turnover: '40 lakh', started: '3 March 2019', contact: 'A. Person', email: 'a@example.com', phone: '9876543210', address: '1 Example Road' };

async function ready(d) {
  const t = d.find(KEY);
  for (const { item, state } of d.status(t).items) {
    if (state === 'MISSING') await d.addPaper(item.paper, item.title, `${item.id}.pdf`, file(item.id), '2027-12-31');
    if (state === 'TO_CHECK') { await d.attach(KEY, item.id, `${item.id}.docx`, file(item.id)); await d.setChecked(KEY, item.id, true); }
  }
}

test('a tender goes from an alert to won, through a gap and a corrigendum', async () => {
  const d = await make();
  await d.saveCompany(facts);
  assert.equal(await d.addText(alert), '1 new');
  await d.startBid(KEY);
  assert.equal(d.find(KEY).bid.waiting, 'decide');
  await d.addDocument(KEY, 'nit.pdf', await document());
  const t = d.find(KEY), said = t.bid.steps.find((s) => s.step === 'assess').output;
  assert.ok(said.lines.some((l) => /meets the ₹10,00,000 it asks for/.test(l.say) && l.page === 2));
  assert.equal(t.bid.undone[0].why, 'A document was added');

  await d.answer(KEY, 'decide', 'bid');
  const off = d.status(d.find(KEY)).items.filter((i) => i.state === 'NOT_NEEDED').map((i) => i.item.id);
  assert.deepEqual(off, ['esi', 'labour', 'form-1.3', 'form-8'], 'what the document never mentions starts as not needed');
  await d.answer(KEY, 'prepare', 'ready');
  assert.equal(d.find(KEY).bid.waiting, 'prepare', 'papers are missing, so it comes back');
  assert.ok(d.find(KEY).bid.steps.at(-1).output.missing.includes('PAN card'));
  for (const id of ['udyam', 'startup']) await d.setNeeded(KEY, id, false);
  await ready(d);
  await d.answer(KEY, 'prepare', 'ready');
  assert.equal(d.find(KEY).bid.waiting, 'submit');
  const packed = d.find(KEY).bid.steps.at(-1).output.files;
  assert.ok(packed.length > 5 && packed.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)) && !packed.some((f) => f.name.startsWith('4 ')));

  assert.equal(await d.addText(alert.replace('20-Jan', '27-Jan')), '1 changed');
  assert.equal(d.find(KEY).bid.waiting, 'prepare', 'a corrigendum sends it back');
  assert.equal(d.find(KEY).bid.undone.at(-1).why, 'The tender changed');
  await d.answer(KEY, 'prepare', 'ready');
  await d.answer(KEY, 'submit', 'yes');
  await d.answer(KEY, 'result', 'won', { winning: '11.8 lakh' });
  const end = d.find(KEY).bid;
  assert.deepEqual([end.done, end.waiting, end.result, end.winning], [true, null, 'won', '1180000']);

  const zip = unzipSync((await d.docketZip(KEY)).bytes), names = Object.keys(zip);
  assert.ok(names.some((n) => n.endsWith('4 Financial/')) && !names.some((n) => /4 Financial\/./.test(n)));
  const start = strFromU8(zip[names.find((n) => n.endsWith('Start here.txt'))]);
  assert.match(start, /Closes: 27 January 2027, 6:00 pm/);
  assert.match(start, /hasn't signed or submitted/);
});

test('it goes on where it stood after the app was closed, and two windows never lose a change', async () => {
  const storage = memoryStorage();
  const a = await make({}, storage);
  await a.addText(alert); await a.startBid(KEY); await a.answer(KEY, 'decide', 'bid');
  const b = await make({}, storage);
  assert.equal(b.find(KEY).bid.waiting, 'prepare');
  await Promise.all([a.addOwn(KEY, 'Site visit letter'), b.setNeeded(KEY, 'udyam', false)]);
  await a.store.open();
  assert.deepEqual([a.find(KEY).docket.own, a.find(KEY).docket.notNeeded], [['Site visit letter'], ['udyam']]);
  await assert.rejects(a.answer(KEY, 'result', 'won'), /moved on/);
});

test('a person can go back, and what they undid stays in the history', async () => {
  const d = await make();
  await d.addText(alert); await d.startBid(KEY); await d.answer(KEY, 'decide', 'pass', { reason: 'time' });
  assert.deepEqual([d.find(KEY).bid.done, d.find(KEY).bid.reason, d.find(KEY).bid.daysLeft], [true, 'time', 21]);
  await d.undo(KEY, 'decide');
  const { bid } = d.find(KEY);
  assert.deepEqual([bid.waiting, bid.decision, bid.undone[0].steps.map((s) => s.step)], ['decide', null, ['decide', 'learn']]);
  const copies = await d.store.earlier();
  await d.store.goBack(copies.at(-1));
  assert.deepEqual(d.records.tenders, []);
});

test('a second person approves when the process asks for it', async () => {
  const d = await make();
  await d.setProcess('approver', true);
  await d.addText(alert); await d.startBid(KEY); await d.answer(KEY, 'decide', 'bid');
  for (const { item } of d.status(d.find(KEY)).items) if (item.kind !== 'THEIRS') await d.setNeeded(KEY, item.id, false);
  await d.answer(KEY, 'prepare', 'ready');
  assert.equal(d.find(KEY).bid.waiting, 'approve');
  await assert.rejects(d.answer(KEY, 'approve', 'yes'), /Say who/);
  await d.answer(KEY, 'approve', 'no', { name: 'B. Partner' });
  assert.equal(d.find(KEY).bid.waiting, 'prepare');
  assert.equal(d.find(KEY).bid.steps.at(-1).by, 'B. Partner');
});

test('a filled form waits to be checked, and a label taught once is kept', async () => {
  const d = await make();
  await d.saveCompany(facts); await d.addText(alert); await d.startBid(KEY); await d.answer(KEY, 'decide', 'bid');
  const form = () => docx(p('Trading style of the firm: ________'), p('Our own reference: ________'));
  const open = await d.openForm('annexure.docx', form());
  assert.deepEqual(open.plan.map((x) => x.value), ['', '']);
  await d.fillForm(KEY, 'form-1.1', open, { b1: 'Example Works', b2: 'R/7' }, { b1: 'name' });
  assert.equal(d.status(d.find(KEY)).items.find((i) => i.item.id === 'form-1.1').state, 'TO_CHECK');
  assert.deepEqual((await d.openForm('next.docx', form())).plan.map((x) => x.value), ['Example Works', '']);
});

test('sources bring tenders in, keys stay out of everything that is kept or carried away', async () => {
  const fetch = async () => new Response(JSON.stringify({ success: true, data: [{ title: 'New lights', tender_notice_no: 'N/1', closing_date: '2027-01-13' }, { title: 'Old lights', tender_notice_no: 'N/2', closing_date: '2026-01-13' }] }));
  const d = await make({ fetch });
  await d.setSource('tendersapi', true, { words: 'lights' }, { key: 'made-up-secret' });
  await d.setAi({ limit: '5' }, 'made-up-ai-secret');
  assert.deepEqual((await d.look()).map((s) => s.say), ['2 read, 1 new']);
  const everything = [JSON.stringify(d.records), ...(await Promise.all((await d.store.earlier()).map((e) => d.store.storage.get('earlier', e)))), strFromU8(unzipSync((await d.backup()).bytes)['records.json'])].join();
  assert.ok(!everything.includes('made-up-secret') && !everything.includes('made-up-ai-secret'));
  await d.forgetSource('tendersapi');
  assert.equal(await d.hasKey('tendersapi'), false);
});

test('a backup comes back whole on another device', async () => {
  const a = await make();
  await a.saveCompany(facts); await a.addPaper('pan', 'PAN card', 'pan.pdf', file('x'), '');
  const { bytes } = await a.backup();
  const b = await make();
  await b.restore(bytes);
  assert.equal(b.records.company.name, 'Example Works');
  assert.equal(strFromU8(await b.store.file('pan.pdf')), 'x');
  await assert.rejects(b.restore(file('nope')), /isn't a backup/);
  assert.equal(safeName('../a:b.pdf'), 'a_b.pdf');
});

test('AI is asked only about what is open, and its answer counts only with a true quote', async () => {
  const PAGES = [{ page: 1, text: 'General notes.' }, { page: 7, text: 'A bidder shall show a yearly turnover not below\nfifteen lakh, that is 15,00,000 rupees.' }];
  const good = { question: 'turnover', value: '1500000', page: 7, quote: 'yearly turnover not below fifteen lakh, that is 15,00,000' };
  assert.equal(verified([good], PAGES).facts[0].value, '1500000');
  for (const bad of [{ ...good, page: 1 }, { ...good, value: '2500000' }, { ...good, quote: 'turnover of 15,00,000 or more' }]) assert.deepEqual(verified([bad], PAGES), { facts: [], dropped: 1 });

  const sent = [];
  const make_ = (reply) => async () => ({ client: { beta: { messages: { create: async (b) => { sent.push(b); return reply; } } } }, model: (x) => x, own: true });
  const reply = { stop_reason: 'end_turn', usage: { input_tokens: 1000, output_tokens: 100 }, content: [{ type: 'text', text: JSON.stringify({ answers: [good] }) }] };
  const base = { settings: { provider: 'anthropic', model: '', limit: '5', spent: {} }, key: { key: 'k' }, pages: PAGES, open: ['turnover'], today: '2026-12-30' };
  const out = await ask({ ...base, make: make_(reply) });
  assert.deepEqual([out.facts.length, out.cents, out.pages], [1, .6, [7]]);
  assert.equal(sent[0].model, 'claude-opus-5-6');
  assert.deepEqual((await ask({ ...base, make: make_({ ...reply, stop_reason: 'refusal' }) })).facts, []);
  await assert.rejects(ask({ ...base, settings: { ...base.settings, limit: '0.01' }, make: make_(reply) }), AiError);
  assert.equal(sent.length, 2, 'nothing was sent past the limit');
  assert.ok(mostCents(MODELS[0], 10000) > 8);
});
test('AI that fails never holds up a bid, and what it spends is counted', async () => {
  const answers = [async () => { throw new AiError("The AI provider didn't accept the key."); }, async () => ({ facts: [{ id: 'years', title: 'x', value: '3', page: 1, quote: 'q', by: 'ai' }], dropped: 0, cents: 2, model: 'M', pages: [1] })];
  const d = await make({ ask: (...a) => answers.shift()(...a) });
  await d.setAi({}, 'k'); await d.setProcess('ai', true);
  await d.addText(alert); await d.addDocument(KEY, 'n.pdf', await pdf(['Nothing said here of use.']));
  await d.startBid(KEY);
  const step = () => d.find(KEY).bid.steps.find((s) => s.step === 'ai').output;
  assert.match(step().note, /didn't accept the key/);
  assert.equal(d.find(KEY).bid.waiting, 'decide');
  await d.undo(KEY, 'read');
  assert.equal(step().facts, 1);
  assert.equal(d.records.ai.spent['2026-12'], 2);
});
