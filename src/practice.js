// Made-up tenders and a made-up company, to try the app and to show it. Every name, number and paper here is invented.
// Practice lives in the page's memory: it never touches the real records, and it is gone when it is closed.
import { zipSync, strToU8 } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { Store, memoryStorage } from './store.js';
import { Desk, dayOf } from './desk.js';
import { keyOf, notice, gstinCheckCharacter } from '../shared-libraries/web/docket-kit/index.js';

const DAY = 864e5;
const text = (s) => strToU8(s);

async function pdf(...pages) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const [title, ...lines] of pages) {
    const page = doc.addPage([595, 842]);
    page.drawText(title, { x: 56, y: 770, size: 14, font: bold });
    let y = 736;
    for (const l of lines) {
      let line = '';
      for (const w of [...l.split(' '), null]) {
        if (w === null || font.widthOfTextAtSize(`${line} ${w}`, 10.5) > 480) { page.drawText(line.trim(), { x: 56, y, size: 10.5, font }); y -= 16; line = ''; }
        if (w !== null) line += ` ${w}`;
      }
      y -= 8;
    }
    page.drawText('Practice document. Everything in it is made up.', { x: 56, y: 40, size: 9, font });
  }
  return doc.save();
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** A bidder information form, the way tenders attach them in Word. */
export function practiceForm() {
  const p = (s, bold) => `<w:p><w:r>${bold ? '<w:rPr><w:b/></w:rPr>' : ''}<w:t xml:space="preserve">${esc(s)}</w:t></w:r></w:p>`;
  const cell = (s, w) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${s === null ? '<w:p/>' : p(s)}</w:tc>`;
  const rows = ['Name of the bidder', 'Registered office address', 'Date of incorporation', 'PAN No.', 'GST Registration No.', 'Average annual turnover', 'Name of the authorised signatory', 'Designation', 'E-mail ID', 'Mobile No.', 'Trading style of the firm', 'Total amount quoted'];
  const border = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((b) => `<w:${b} w:val="single" w:sz="4" w:color="888888"/>`).join('');
  const table = `<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders></w:tblPr><w:tblGrid><w:gridCol w:w="700"/><w:gridCol w:w="3800"/><w:gridCol w:w="4500"/></w:tblGrid>${rows.map((r, i) => `<w:tr>${cell(String(i + 1), 700)}${cell(r, 3800)}${cell(null, 4500)}</w:tr>`).join('')}</w:tbl>`;
  return zipSync({
    '[Content_Types].xml': text('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    '_rels/.rels': text('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
    'word/document.xml': text(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${p('ANNEXURE II: BIDDER INFORMATION', true)}${p('Practice form. Everything in it is made up.')}${table}${p('')}${p('Signature with seal: ____________________')}${p('Date: ____________')}</w:body></w:document>`),
  });
}

const PAPERS = [['pan', 'PAN card', null], ['gst', 'GST registration', null], ['epf', 'EPF registration', null], ['esi', 'ESI registration', null], ['udyam', 'Udyam registration', null]];

/** The answer of the made-up provider that only practice has. */
export function practiceFeed(now) {
  const day = (n) => dayOf(new Date(now.getTime() + n * DAY));
  return { tenders: [
    { title: 'Street lighting upkeep in the old town, 640 poles', tenderRefNo: 'EX/ELE/2031', organisation: 'Example Town Council', location: 'Warangal', estimatedCost: '18.6 lakh', closingDate: `${day(16)} 15:00` },
    { title: 'Catering at the officers’ guest house', tenderRefNo: 'EX/CAT/114', organisation: 'Example Training Institute', location: 'Hyderabad', estimatedCost: '9 lakh', closingDate: `${day(11)} 17:00` },
    { title: 'Solar street lights for 12 villages', tenderRefNo: 'EX/SOL/77', organisation: 'Example Rural Works', location: 'Nizamabad', estimatedCost: '42 lakh', closingDate: `${day(24)} 14:00` },
  ] };
}

/** A desk full of made-up work, at every stage a bid goes through. */
export async function practiceDesk(tools, now = () => new Date()) {
  const day = (n) => dayOf(new Date(now().getTime() + n * DAY));
  const feed = async (url, options) => (url.startsWith('https://practice.invalid/') ? new Response(JSON.stringify(practiceFeed(now()))) : tools.fetch(url, options));
  const desk = new Desk(await new Store(memoryStorage(), now).open(), { ...tools, fetch: feed, aiFetch: tools.fetch }, now);
  desk.practice = true;
  const gst = '36ABCDE1234F1Z';
  await desk.saveCompany({
    name: 'Example Electricals Pvt Ltd', kind: 'Private limited', started: '12 June 2016', address: '14 Example Road, Hyderabad', pin: '500081', turnover: '62 lakh', largest: '21 lakh', pan: 'ABCDE1234F', gstin: gst + gstinCheckCharacter(gst),
    epf: 'APHYD0000000', esi: '52000000000000000', udyam: 'UDYAM-TS-00-0000000', contact: 'A. Person', role: 'Director', email: 'bids@example.com', phone: '9876543210', bank: 'Example Bank, Main Branch',
  });
  for (const [kind, title, until] of PAPERS) await desk.addPaper(kind, title, `${title}.pdf`, await pdf([title, 'This stands in for the real paper.']), until);
  await desk.addPaper('labour', 'Labour registration', 'Labour registration.pdf', await pdf(['Labour registration', 'This stands in for the real paper.']), day(9));
  await desk.setRule({ anyOf: ['lighting', 'street lights', 'electrical', 'catering'], noneOf: [], places: [], from: '', upTo: '1 crore', minDaysLeft: '3' });

  const add = async (title, more, closes) => { const n = notice({ title, seenIn: 'a practice alert', closes: `${day(closes)}T15:00`, ...more }); await desk.take([{ notice: n }]); return keyOf(n); };
  const decide = async (key, answer, reason) => { await desk.startBid(key); await desk.answer(key, 'decide', answer, { reason }); return key; };
  /** Fills a docket except for the items named. */
  const fill = async (key, except = []) => {
    for (const { item, state } of desk.status(desk.find(key)).items) {
      if (except.includes(item.id)) continue;
      if (item.id === 'startup' || state === 'MISSING' || state === 'EXPIRES_TOO_SOON') await desk.setNeeded(key, item.id, false);
      if (state === 'TO_CHECK') { await desk.attach(key, item.id, `${item.title.split(':')[0]}.pdf`, await pdf([item.title, 'This stands in for the filled form.'])); await desk.setChecked(key, item.id, true); }
    }
    return key;
  };

  // Bids that are over. What was decided in them is what the app learns from.
  const past = async (title, more, result, winning) => { const key = await fill(await decide(await add(title, more, 6), 'bid')); await desk.answer(key, 'prepare', 'ready'); await desk.answer(key, 'submit', 'yes'); await desk.answer(key, 'result', result, { winning }); };
  await past('Electrical upkeep of the council office', { reference: 'EX/ELE/1804', issuer: 'Example Municipal Corporation', place: 'Hyderabad', value: '1420000' }, 'won', '13.2 lakh');
  await past('Street lighting repairs, ward 3', { reference: 'EX/ELE/1911', issuer: 'Example Municipal Corporation', place: 'Hyderabad', value: '1680000' }, 'lost', '14.9 lakh');
  await decide(await add('Catering for the staff canteen', { reference: 'EX/CAT/090', issuer: 'Example Hospital', place: 'Hyderabad', value: '2400000' }, 12), 'pass', 'work');
  await decide(await add('Catering services at the hostel', { reference: 'EX/CAT/097', issuer: 'Example University', place: 'Hyderabad', value: '3100000' }, 9), 'pass', 'work');

  // One waiting for its result, one almost ready, one to decide on, and one that has just come in.
  const sent = await fill(await decide(await add('Rewiring of the district library', { reference: 'EX/ELE/2007', issuer: 'Example Libraries Board', place: 'Karimnagar', value: '2250000' }, 5), 'bid'));
  await desk.answer(sent, 'prepare', 'ready'); await desk.answer(sent, 'submit', 'yes');

  const nearly = await add('Electrical maintenance at the bus station', { reference: 'EX/ELE/2019', issuer: 'Example Transport Corporation', place: 'Hyderabad', value: '1950000' }, 12);
  await desk.addDocument(nearly, 'Bus station tender.pdf', await pdf(['NOTICE INVITING TENDER', 'Electrical maintenance at the bus station.', 'Earnest Money Deposit (EMD) of Rs. 39,000 by demand draft.', 'EPF and ESI registration are compulsory. A valid labour licence must be shown.'], ['WHO MAY BID', 'The bidder must have at least 5 years of experience in electrical maintenance.', 'Average annual turnover of not less than Rs. 25 lakh in the last three years.', 'Fill in Annexure II, bidder information.']));
  await fill(await decide(nearly, 'bid'), ['labour', 'form-1.1']);

  const hero = await add('Annual maintenance of street lighting, wards 7 and 8', { reference: 'EX/ELE/2024', issuer: 'Example Municipal Corporation', place: 'Hyderabad', value: '2150000' }, 21);
  await desk.addDocument(hero, 'Street lighting tender.pdf', await pdf(
    ['NOTICE INVITING TENDER', 'Annual maintenance of street lighting, wards 7 and 8.', 'Earnest Money Deposit (EMD) of Rs. 43,000 by demand draft. Micro and small enterprises holding a Udyam registration are exempt.', 'Bids shall remain valid for 120 days.'],
    ['WHO MAY BID', 'The bidder must have at least 7 (seven) years of experience in street lighting.', 'Average annual financial turnover should be at least 60% of the estimated value.', 'One similar work of not less than Rs. 17 lakh in the last five years.'],
    ['PAPERS TO ATTACH', 'EPF and ESI registration. A valid labour licence. ISO 9001 certificate. An affidavit that the firm is not blacklisted.'],
  ));
  await desk.startBid(hero);
  await add('Printing of examination papers', { reference: 'EX/PRN/310', issuer: 'Example University', place: 'Hyderabad', value: '800000' }, 8);
  await desk.setSource('practice', true, {}, {});
  return desk;
}
