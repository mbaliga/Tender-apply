// Every company, tender and number here is made up.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
import { docx, p, row, pdf, pdfWithFields } from './helpers.js';
import { readFile, noticesIn, docxText } from '../src/read.js';
import { openForm, planFor, about } from '../src/forms.js';
import { empty } from '../src/records.js';

const tools = { pdfjs };
const company = { name: 'Example Works & Sons', pan: 'ABCDE1234F', started: '2019-03-03', turnover: '1250000', address: '1 Example Road, Hyderabad', email: 'bids@example.com' };
const records = { ...empty(), company };
const bytes = (s) => new TextEncoder().encode(s);

test('a PDF notice is read from its table, and a tender document page by page', async () => {
  const file = await pdf(['NOTICE INVITING TENDER', 'Tender ID              2026_EXMP_000002_1', 'Tender Title           Supply of road signs', 'Closing Date   05-Feb-2027 03:00 PM', 'Location : Warangal'], ['Earnest money deposit: Rs. 25,000']);
  const read = await readFile('nit.pdf', file, tools);
  assert.equal(read.pages.length, 2);
  const [n] = noticesIn('nit.pdf', read);
  assert.deepEqual([n.title, n.reference, n.closes, n.place, n.seenIn], ['Supply of road signs', '2026_EXMP_000002_1', '2027-02-05T15:00', 'Warangal', 'nit.pdf, page 1']);
});
test('a scan, a broken file and an unknown one say so', async () => {
  await assert.rejects(readFile('scan.pdf', await pdf([]), tools), /scan/);
  await assert.rejects(readFile('bad.pdf', bytes('%PDF-nope'), tools), /can't be opened/);
  await assert.rejects(readFile('a.zip', new Uint8Array([1])), /isn't a PDF/);
  const scan = { pdfPage: async () => [{ text: 'Title:', box: [0, 0, .1, .02] }, { text: 'Bridge', box: [.11, 0, .2, .02] }] };
  assert.equal(noticesIn('scan.pdf', await readFile('scan.pdf', await pdf([]), { pdfjs, scan }))[0].title, 'Bridge');
});
test('an e-mail is read, plain or as a table', async () => {
  const head = 'From: alerts@example.org\r\nSubject: Tender alert\r\nMIME-Version: 1.0\r\n';
  const plain = await readFile('a.eml', bytes(`${head}Content-Type: text/plain; charset=utf-8\r\n\r\nTender ID: X-1\r\nTitle: Street lights`), tools);
  assert.equal(noticesIn('a.eml', plain)[0].seenIn, 'e-mail “Tender alert”');
  const html = await readFile('b.eml', bytes(`${head}Content-Type: text/html; charset=utf-8\r\n\r\n<html><head><title>Title: no</title></head><body><table><tr><td><b>Tender ID</b></td><td>X-1</td></tr><tr><td>Title:</td><td>A &amp; B</td></tr></table></body></html>`), tools);
  assert.deepEqual(noticesIn('b.eml', html).map((n) => [n.reference, n.title]), [['X-1', 'A & B']]);
});

const form = () => docx(
  p('ANNEXURE II: BIDDER INFORMATION'), p('Name of the ', 'Bidder: ____', '______'), p('PAN No. ........ and Date of establishment: ____________.'),
  `<w:tbl>${row('S.No', 'Particulars', 'Details')}${row('1', 'Registered office address', null)}${row('2', 'Average annual turnover', ':', null)}${row('3', 'Total price quoted', null)}${row('Year', null, null)}</w:tbl>`,
  p('Vendor code allotted by us: ______'), p('Signature of the authorised signatory: ____________'), p('Date: ______'),
);
test('a Word form is filled where it asks for company facts, and nowhere else', async () => {
  const f = await openForm('annexure.docx', form(), tools);
  const plan = planFor(f, records);
  assert.deepEqual(plan.map((b) => [b.label, b.field ?? (b.theirs ? 'theirs' : 'ask')]), [
    ['Name of the Bidder', 'name'], ['PAN No.', 'pan'], ['and Date of establishment', 'ask'], ['Registered office address', 'address'], ['Average annual turnover', 'turnover'],
    ['Total price quoted', 'theirs'], ['Vendor code allotted by us', 'ask'], ['Signature of the authorised signatory', 'theirs'], ['Date', 'theirs'],
  ]);
  const { bytes: out } = await f.fill(Object.fromEntries(plan.map((b) => [b.id, b.field ? b.value : ''])));
  const text = docxText(out);
  assert.match(text, /Name of the Bidder: Example Works & Sons/);
  assert.match(text, /PAN No\. +ABCDE1234F and Date of establishment: _{12}/);
  assert.match(text, /2: Average annual turnover: :: Rs\. 12,50,000/);
  assert.match(text, /Signature of the authorised signatory: _{12}/);
  const xml = strFromU8(unzipSync(out)['word/document.xml']);
  assert.ok(xml.includes('Example Works &amp; Sons') && !xml.includes('undefined'));
  assert.equal((xml.match(/<w:p[ >]/g) || []).length, (xml.match(/<\/w:p>/g) || []).length + (xml.match(/<w:p [^>]*\/>/g) || []).length);
});
test('a label the person explained once is known the next time', () => {
  assert.deepEqual(about('3. Firm’s trading style (in capitals):', { 'firm s trading style': 'name' }), { field: 'name', learned: true });
  assert.deepEqual(about('(iv) E-mail ID'), { field: 'email', learned: false });
  for (const l of ['Signature with seal', 'Rate per unit', 'I hereby declare that', 'Place', 'Total amount in words']) assert.equal(about(l).theirs, true, l);
});
test('a PDF is filled in its fields, or on its dotted lines, and says what it could not put in', async () => {
  const fields = await openForm('f.pdf', await pdfWithFields(), tools);
  const plan = planFor(fields, records);
  assert.deepEqual(plan.map((b) => [b.label, b.field ?? (b.theirs ? 'theirs' : 'ask')]), [['bidder name', 'name'], ['PAN', 'pan'], ['price total', 'theirs']]);
  const done = await PDFDocument.load((await fields.fill({ b1: 'Example Works', b2: 'ABCDE1234F' })).bytes);
  assert.equal(done.getForm().getTextField('txtPAN').getText(), 'ABCDE1234F');

  const flat = await openForm('g.pdf', await pdf(['Name of the firm: ______________________________', 'Email ID ....................  PAN: ____', 'Signature: ______________']), tools);
  const lines = planFor(flat, records);
  assert.deepEqual(lines.map((b) => b.field ?? (b.theirs ? 'theirs' : 'ask')), ['name', 'email', 'pan', 'theirs']);
  const { bytes: out, left } = await flat.fill(Object.fromEntries(lines.map((b) => [b.id, b.value])));
  assert.deepEqual(left, ['PAN: the answer is too long for its space.']);
  assert.match((await readFile('g.pdf', out, tools)).pages[0].text, /Example Works & Sons/);
  assert.deepEqual((await flat.fill({ b1: 'రామయ్య' })).left, ["Name of the firm: this PDF's letters can't show the answer."]);
  await assert.rejects(openForm('old.doc', bytes('x'), tools), /save it as \.docx/);
});

test('a bid document from GeM is read, in its own wording', async () => {
  const file = await pdf([
    'Bid Number: GEM/2026/B/0000001', 'Dated: 20-12-2026', 'Bid End Date/Time     15-01-2027 15:00:00', 'Bid Opening Date/Time     15-01-2027 15:30:00', 'Ministry/State Name     Ministry Of Examples', 'Organisation Name     Example Railway', 'Item Category     Annual Maintenance of Street Lights (Q3)',
    'Minimum Average Annual Turnover of the bidder (For 3 Years)     15 Lakh (s)', 'Years of Past Experience Required for same/similar service     3 Year (s)', 'Estimated Bid Value     2250000', 'EMD Amount     45000',
  ]);
  const read = await readFile('GeM-Bidding.pdf', file, tools), [n] = noticesIn('GeM-Bidding.pdf', read);
  assert.deepEqual([n.title, n.reference, n.issuer, n.value, n.closes, n.opens], ['Annual Maintenance of Street Lights (Q3)', 'GEM/2026/B/0000001', 'Example Railway', '2250000', '2027-01-15T15:00', '2027-01-15T15:30']);
  const { readAsks } = await import('../src/asks.js');
  assert.deepEqual(Object.fromEntries(readAsks(read.pages).facts.map((f) => [f.id, f.value])), { turnover: '1500000', years: '3', emd: '45000' });
});

test('a question in a box of its own is answered under it, and nobody else gets the address', async () => {
  const form = await openForm('spd.docx', docx(p('Form ELI - 1.1: Bidder Information Form'), row("Bidder's name"), row("Bidder's legal address [in country of registration]:"), row('Name of Employer', null), row('Address:', null)), tools);
  const plan = planFor(form, records);
  assert.deepEqual(plan.map((b) => [b.label, b.value, b.under]), [["Bidder's name", company.name, 'Form ELI - 1.1: Bidder Information Form'], ["Bidder's legal address [in country of registration]:", company.address, 'Form ELI - 1.1: Bidder Information Form'], ['Name of Employer', '', 'Form ELI - 1.1: Bidder Information Form'], ['Address:', '', 'Form ELI - 1.1: Bidder Information Form']]);
  const { bytes: out } = await form.fill(Object.fromEntries(plan.map((b) => [b.id, b.value])));
  assert.match(await docxText(out), /Bidder's name Example Works & Sons/);
});
