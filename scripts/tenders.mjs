// Writes the open tenders that the live app starts with. They come from the World Bank's open dataset "Procurement
// Notice" (DS00979), which the Bank licenses under CC BY 4.0. Run by CI once a day: `node scripts/tenders.mjs out.json`.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const API = 'https://datacatalogapi.worldbank.org/dexapps/fone/api/apiservice?datasetId=DS00979&resourceId=RS00909&type=json';
const PAGE = 1000, PAGES = 15;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** The dataset writes a day as 16-Sep-2005. */
export const isoDay = (v) => { const m = /^(\d{1,2})-([a-z]{3})-(\d{4})$/i.exec(v || ''), at = m ? MONTHS.indexOf(m[2].toLowerCase()) : -1; return at < 0 ? null : `${m[3]}-${String(at + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`; };
const STATES = ['Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Delhi', 'Puducherry', 'Chennai', 'Jammu', 'Kashmir', 'Ladakh'];
const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim() || null;

/** The open tenders for work in India among the dataset's [rows]. Only what the dataset itself holds goes in. */
export function openIn(rows, today) {
  const seen = new Set();
  return rows.flatMap((r) => {
    const closes = isoDay(r.deadline_date), id = /^https:\/\/projects\.worldbank\.org\/\S+\/(OP\d+)$/.exec(r.url || '')?.[1];
    if (r.country_name !== 'India' || !closes || closes < today || !id || seen.has(id) || /award|general procurement/i.test(r.notice_type || '') || !clean(r.bid_description)) return [];
    seen.add(id);
    const said = `${r.bid_description} ${r.project_name}`, places = STATES.filter((s) => new RegExp(`\\b${s}\\b`, 'i').test(said));
    return [{ id, title: clean(r.bid_description), project: clean(r.project_name), place: places.slice(0, 2).join(', ') || 'India', type: clean(r.notice_type), category: clean(r.procurement_category), sector: clean(r.sector), published: isoDay(r.publication_date), closes, link: r.url }];
  }).sort((a, b) => (a.closes < b.closes ? -1 : a.closes > b.closes ? 1 : a.id < b.id ? -1 : 1));
}

async function page(skip, top = PAGE) {
  for (let n = 0; ; n++) {
    try {
      const r = await fetch(`${API}&top=${top}&skip=${skip}`, { signal: AbortSignal.timeout(90000) });
      if (!r.ok) throw new Error(`the dataset answered ${r.status}`);
      return JSON.parse(await r.text());
    } catch (e) { if (n >= 2) throw e; await new Promise((ok) => setTimeout(ok, 5000 * (n + 1))); }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const now = new Date(), today = now.toISOString().slice(0, 10), { count } = await page(0, 1), rows = [], by = [];
  // The newest notices stand last. Fifteen thousand of them reach back more than half a year.
  for (let n = 1; n <= PAGES; n++) { const { data } = await page(Math.max(0, count - n * PAGE)); by.push(openIn(data, today).length); rows.push(...data); }
  const tenders = openIn(rows, today), oldest = rows.map((r) => isoDay(r.publication_date)).filter(Boolean).sort()[0];
  console.log(`${rows.length} of ${count} notices read, back to ${oldest}. Open in India: ${tenders.length}. By page, newest first: ${by.join(' ')}`);
  for (const t of tenders.slice(0, 8)) console.log(`  ${t.closes} | ${t.place} | ${t.type} | ${t.title.slice(0, 90)}`);
  if (!tenders.length) throw new Error('No open tender was found, which is unlikely. Nothing was written.');
  const out = process.argv[2];
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({
    source: 'The World Bank: Procurement Notice: World Bank Group', dataset: 'https://financesone.worldbank.org/procurement-notice/DS00979', licence: 'CC BY 4.0', licenceLink: 'https://creativecommons.org/licenses/by/4.0/',
    changes: 'Only open notices for India are kept. Places are read from the titles. The World Bank does not endorse this app.', fetched: now.toISOString(), tenders,
  }, null, 1));
  JSON.parse(readFileSync(out, 'utf8'));
}
