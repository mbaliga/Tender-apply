// Every company, tender, key and number here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import { empty, readRecords, newDocket } from '../src/records.js';
import { readAsks, gapsIn } from '../src/asks.js';
import { planFor } from '../src/forms.js';
import { openIn, isoDay } from '../scripts/tenders.mjs';
import { assess } from '../src/assess.js';
import * as bid from '../src/bid.js';
import * as learn from '../src/learn.js';
import { sourceOf, readAnswer, look, feedTime } from '../src/sources.js';
import { notice } from '../shared-libraries/web/docket-kit/index.js';

const today = '2026-12-30';
const tender = (title, more = {}, b = null) => ({ notice: notice({ title, closes: '2027-01-20T15:00', issuer: 'Example Corporation', ...more }), changes: [], hidden: false, asks: null, docket: null, bid: b });
const passed = (reason, daysLeft = 20) => ({ decision: 'pass', reason, daysLeft, steps: [] });
const taken = (daysLeft = 20) => ({ decision: 'bid', daysLeft, steps: [] });

const PAGES = [
  { page: 1, text: 'NOTICE INVITING TENDER. Earnest Money Deposit (EMD): Rs. 25,000/- in the form of a demand draft. Tender fee of ₹ 1,180.' },
  { page: 2, text: 'The bidder should have an average annual financial turnover of at least 30% of the estimated value during the last three years. The bidder must have 5 (five) years of experience in similar services. EPF and ESI registration are compulsory. Bids shall remain valid for 120 days.' },
  { page: 3, text: 'An affidavit that the firm is not blacklisted. ISO 9001 certificate. Micro and small enterprises may be exempt.' },
];

test('what a tender asks is found with its page and its words', () => {
  const asks = readAsks(PAGES);
  const f = (id) => asks.facts.find((x) => x.id === id);
  assert.deepEqual([f('emd').value, f('emd').page, f('fee').value], ['25000', 1, '1180']);
  assert.deepEqual([f('turnover').share, f('turnover').value, f('turnover').page], [30, null, 2]);
  assert.deepEqual([f('years').value, f('validity').value], ['5', '120']);
  assert.match(f('emd').quote, /Rs\. 25,000/);
  assert.deepEqual(asks.mentions.map((m) => m.id).sort(), ['epf', 'esi', 'udyam']);
  assert.deepEqual(asks.more.map((m) => m.title), ['ISO certificate', 'Affidavit of not being blacklisted']);
  assert.deepEqual(gapsIn(asks), []);
  assert.deepEqual(gapsIn(readAsks([{ page: 1, text: 'See clause 5 of Rs 5. Turnover as decided.' }])), ['emd', 'turnover', 'years']);
});

test('an assessment gives its reasons and never more than a lean', () => {
  const r = { ...empty(), company: { turnover: '500000', started: '2024-01-01' } };
  const t = { ...tender('Street lighting', { value: '1000000' }), asks: readAsks(PAGES) };
  const a = assess(r, t, today);
  assert.equal(a.lean, 'pass');
  assert.ok(a.lines.some((l) => l.state === 'good' && l.say === 'Your turnover of ₹5,00,000 meets the ₹3,00,000 it asks for.' && l.page === 2));
  assert.ok(a.lines.some((l) => l.state === 'bad' && /5 years of experience, and your company is 2 years old/.test(l.say)));
  assert.equal(assess(r, tender('x'), today).lean, 'look');
});

const work = (check) => ({ read: async () => ({ open: 0 }), ai: async () => ({ cents: 3 }), assess: async () => ({ lean: 'bid' }), check, pack: async () => ({ files: [] }), learn: async () => ({}) });
const person = (step, answer) => ({ step, at: 't', by: 'you', output: { answer } });

test('the process is a valid loop with every step switched on or off, and exports as BPMN', () => {
  for (const p of [{}, { ai: true }, { approver: true }, { ai: true, approver: true }]) assert.deepEqual(bid.problems(p), []);
  const xml = bid.bpmn({ approver: true });
  for (const x of ['<bpmn:userTask', '<bpmn:exclusiveGateway', '<bpmndi:BPMNShape', 'Hand over']) assert.ok(xml.includes(x), x);
});
test('a bid goes round until everything is there, and goes on after the app was closed', async () => {
  let tries = 0;
  const w = work(async () => ({ passed: ++tries > 1 }));
  let kept = [];
  const next = async (...answer) => { if (answer.length) kept = [...kept, person(...answer)]; const r = await bid.walk({}, JSON.parse(JSON.stringify(kept)), w, () => 't'); kept = r.steps; assert.equal(r.problem, null); return r.waiting ?? r.done; };
  assert.equal(await next(), 'decide');
  assert.equal(await next('decide', 'bid'), 'prepare');
  assert.equal(await next('prepare', 'ready'), 'prepare', 'something was missing');
  assert.equal(await next('prepare', 'ready'), 'submit');
  assert.equal(tries, 2, 'a step that was done is not done again');
  assert.equal(await next('submit', 'yes'), 'result');
  assert.equal(await next('result', 'won'), true);
  const back = bid.before(kept, 'prepare');
  assert.deepEqual([back.kept.at(-1).step, back.undone[0].step], ['check', 'prepare']);
});
test('a pass ends the bid, and AI runs only when something is open', async () => {
  const steps = async (open) => (await bid.walk({ ai: true }, [], { ...work(), read: async () => ({ open }) }, () => 't')).steps.map((s) => s.step);
  assert.deepEqual(await steps(0), ['read', 'assess']);
  assert.deepEqual(await steps(2), ['read', 'ai', 'assess']);
  const first = await bid.walk({}, [], work(), () => 't');
  const end = await bid.walk({}, [...first.steps, person('decide', 'pass')], work(), () => 't');
  assert.deepEqual([end.done, end.steps.at(-1).step], [true, 'learn']);
});
test('a step that fails says so and keeps nothing false', async () => {
  const r = await bid.walk({}, [], { ...work(), assess: async () => { throw new Error('no company file'); } }, () => 't');
  assert.deepEqual([r.done, r.waiting, r.steps.map((s) => s.step)], [false, null, ['read']]);
  assert.match(r.problem, /no company file/);
});

test('it suggests a rule from what was passed on, and a person decides', () => {
  const r = { ...empty(), tenders: [tender('Annual catering for hostel', {}, passed('work')), tender('Catering at the guest house', {}, passed('work')), tender('Street lighting upkeep', {}, taken())] };
  const [s] = learn.suggestions(r);
  assert.equal(s.id, 'without:catering');
  const next = learn.accept(r, s.id, today);
  assert.deepEqual(next.rule.noneOf, ['catering']);
  assert.deepEqual(learn.suggestions(next), []);
  assert.deepEqual(learn.suggestions(learn.decline(r, s.id)), []);
  const back = learn.takeBack(next);
  assert.deepEqual([back.rule.noneOf, learn.suggestions(back)], [[], []]);
  assert.deepEqual(learn.suggestions({ ...r, tenders: r.tenders.slice(1) }), [], 'once is not a pattern');
});
test('it suggests days, sizes, places, words and papers, and holds back where a bid says otherwise', () => {
  const ids = (tenders, rule = {}) => learn.suggestions({ ...empty(), rule: { ...empty().rule, ...rule }, tenders }).map((s) => s.id);
  assert.deepEqual(ids([tender('a', {}, passed('time', 4)), tender('b', {}, passed('time', 6)), tender('c', {}, taken(15))]), ['days:7']);
  assert.deepEqual(ids([tender('a', {}, passed('time', 4)), tender('b', {}, passed('time', 6)), tender('c', {}, taken(5))]), []);
  assert.deepEqual(ids([tender('a', { value: '90000000' }, passed('big')), tender('b', { value: '50000000' }, passed('big')), tender('c', { value: '1000000' }, taken())]), ['upTo:49999999']);
  assert.deepEqual(ids([tender('a', { place: 'Pune' }, passed('place')), tender('b', { place: 'Surat' }, passed('place')), tender('c', { place: 'Hyderabad' }, taken())]), ['places:Hyderabad']);
  assert.deepEqual(ids([tender('Solar pumps', {}, taken()), tender('Solar lamps', {}, taken())], { anyOf: ['lighting'] }), ['with:solar']);
  const own = { ...newDocket(), own: ['Site visit letter'] };
  assert.deepEqual(ids([{ ...tender('a'), docket: own }, { ...tender('b'), docket: own }]), ['usual:Site visit letter']);
});

test('each provider is asked in its own way, and its answer is read', async () => {
  const seen = [];
  const answer = (body, status = 200) => async (url, options) => { seen.push({ url, options }); return new Response(JSON.stringify(body), { status }); };
  const ask = (id, set, key, body, status) => look(sourceOf(id), set, key, { today, since: '2026-12-28', fetcher: answer(body, status) });
  const a = await ask('tendersapi', { words: 'lighting' }, { key: 'made-up-key' }, { success: true, data: [{ title: 'Street lights', tender_notice_no: 'T/1', purchaser_name: 'Example Board', closing_date: '2027-01-13', tender_value: '480000', currency: 'INR', notice_document: 'https://example.com/a.pdf' }] });
  assert.deepEqual([a.found[0].notice.title, a.found[0].notice.value, a.found[0].notice.closes], ['Street lights', '480000', '2027-01-13T00:00']);
  assert.equal(seen[0].options.headers.Authorization, 'Bearer made-up-key');
  assert.deepEqual([JSON.parse(seen[0].options.body).from, JSON.parse(seen[0].options.body).keyword], ['28-12-2026', 'lighting']);
  const g = await ask('tenderpulse', {}, {}, { status: 'demo', results: [{ bid_no: 'GEM/2026/B/1', items_full: 'LED street light', department: 'Example Dept', end_date: '2027-01-05 15:00:00', delivery_city: 'Warangal' }] });
  assert.deepEqual([g.sample, g.found[0].notice.closes, g.found[0].notice.place], [true, '2027-01-05T15:00', 'Warangal']);
  const w = await ask('worldbank', {}, {}, { fetched: '2027-01-01T01:20:00Z', tenders: [{ id: 'OP2', title: 'Minor irrigation works', project: 'Example Irrigation Project', place: 'West Bengal', type: 'Invitation for Bids', closes: '2027-01-08', link: 'https://projects.worldbank.org/en/projects-operations/procurement-detail/OP2' }] });
  assert.deepEqual([w.found.length, w.found[0].notice.closes, w.found[0].text], [1, '2027-01-08T00:00', null]);
  assert.deepEqual([w.asOf, w.found[0].notice.issuer, seen.at(-1).url], ['2027-01-01T01:20:00Z', 'Example Irrigation Project', 'https://mbaliga.github.io/tender-apply/data/tenders.json']);
  const t = await ask('tendersontime', { user: 'u' }, { key: 'k' }, { status: 'success', data: [{ TOT_ID: '77', Short_Desc: 'Road signs', Purchaser_Name: 'Example PWD', Deadline: '05-02-2027', Est_Cost: '12.5 lakh' }] });
  assert.deepEqual([t.found[0].notice.title, t.found[0].notice.issuer, t.found[0].notice.closes, t.found[0].notice.value], ['Road signs', 'Example PWD', '2027-02-05T00:00', '1250000']);
  const o = await ask('other', { url: 'https://api.example.com/t?k={key}&d={since}' }, { key: 'a b' }, { payload: { items: [{ tenderTitle: 'Bridge', tenderRefNo: 'B1', link: 'javascript:alert(1)' }] } });
  assert.deepEqual([o.found[0].notice.reference, o.found[0].notice.link], ['B1', null]);
  assert.equal(seen.at(-1).url, 'https://api.example.com/t?k=a%20b&d=2026-12-28');
});
test('a refusal is said plainly, and never repeats the key', async () => {
  const go = (fetcher, set = {}, key = { key: 'secret-1' }, id = 'tendersapi') => look(sourceOf(id), set, key, { today, fetcher }).then(() => 'fine', (e) => e.message);
  assert.match(await go(async () => new Response('{}', { status: 401 })), /didn't accept the key/);
  assert.match(await go(async () => { throw new TypeError('Failed to fetch https://x?key=secret-1'); }), /can't be reached from a browser/);
  assert.equal(await go(async () => new Response(JSON.stringify({ success: false, message: 'bad token secret-1' }))), 'TendersAPI says: bad token •••');
  assert.match(await go(async () => new Response('<html>')), /isn't JSON/);
  assert.match(await go(null, {}, {}), /needs your API key/);
  assert.match(await go(null, { url: 'http://x.example.com' }, {}, 'other'), /https/);
});
test("a feed's times are read, and one in UTC is moved to India", () => {
  assert.deepEqual(['2027-01-05T09:30:00Z', '2027-01-05 15:00:00', '2027-01-05', '05-Jan-2027 03:00 PM', 'soon', null].map(feedTime), ['2027-01-05T15:00', '2027-01-05T15:00', '2027-01-05T00:00', '2027-01-05T15:00', null, null]);
});
test('records of another version are refused', () => { assert.throws(() => readRecords({ version: 1 }), /another version/); assert.equal(readRecords(empty()).version, 2); });

test('a figure belongs to the sentence that names it', () => {
  const read = (text) => Object.fromEntries(readAsks([{ page: 1, text }]).facts.map((f) => [f.id, f.value ?? `${f.share}%`]));
  assert.deepEqual(read('Average annual financial turnover should be at least 60% of the estimated value. One similar work of not less than Rs. 17 lakh in the last five years.'), { turnover: '60%', similar: '1700000' });
  assert.deepEqual(read('EMD of Rs. 43,000 as per Clause No. 7. Turnover of M/s. Bidder must be Rs. 25 lakh.'), { emd: '43000', turnover: '2500000' });
});

test("a real tender's own labels: the second person and a named year stay open", () => {
  const r = empty(); r.company = { name: 'Example Ltd', turnover: '6200000', contact: 'A. Person', role: 'Director', email: 'a@example.com', phone: '9876543210' };
  const labels = ['Name of the Party', 'Office Address for Postal Communication', 'Designation', 'Email', 'Designation', 'Email', 'Annual Turn Over (2023-24, 2024-25)', 'Average annual turnover', 'Signature and Seal of Tenderer'];
  const plan = planFor({ blanks: labels.map((label, i) => ({ id: String(i), label, how: {} })) }, r);
  assert.deepEqual(plan.map((b) => (b.theirs ? 'theirs' : b.value)), ['Example Ltd', '', 'Director', 'a@example.com', '', '', '', 'Rs. 62,00,000', 'theirs']);
  assert.equal(plan[6].field, undefined);
});

test('the daily list keeps open notices for India and nothing else', () => {
  const row = (o) => ({ bid_description: 'Canal repair in West Bengal', project_name: 'Example Project', country_name: 'India', deadline_date: '08-Jan-2027', publication_date: '16-Dec-2026', notice_type: 'Invitation for Bids', url: 'https://projects.worldbank.org/en/projects-operations/procurement-detail/OP1', ...o });
  const out = openIn([row({}), row({}), row({ country_name: 'Kenya' }), row({ deadline_date: '31-Dec-2026' }), row({ notice_type: 'Contract Award' }), row({ url: 'javascript:1' }), row({ deadline_date: null })], '2027-01-01');
  assert.deepEqual(out.map((t) => [t.id, t.place, t.closes, t.published]), [['OP1', 'West Bengal', '2027-01-08', '2026-12-16']]);
  assert.equal(isoDay('soon'), null);
});

test("an address after somebody else's name stays open", () => {
  const r = empty(); r.company = { name: 'Example Ltd', address: '14 Example Road', phone: '9876543210' };
  const plan = (labels, under) => planFor({ blanks: labels.map((label, i) => ({ id: String(i), label, how: {}, under })) }, r).map((b) => b.value);
  assert.deepEqual(plan(['Bidder’s Name', 'Address', 'Name of Employer', 'Address', 'Telephone', 'Address of the bidder']), ['Example Ltd', '14 Example Road', '', '', '', '14 Example Road']);
});

test('years asked of the staff are not asked of the company', () => {
  const years = (text) => readAsks([{ page: 1, text }]).facts.find((f) => f.id === 'years')?.value ?? null;
  assert.deepEqual([years('The site engineer needs 10 years of experience. The bidder must have 5 years of experience.'), years('The supervisor needs 10 years of experience.')], ['5', null]);
});
