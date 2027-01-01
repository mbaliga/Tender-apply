// What a tender asks of a bidder, found by its usual wordings. No AI: each finding is a pattern, with its page and the
// words it came from, so a person can look. What these patterns miss is left to a person, or to AI where it is set up.
import { money } from '../shared-libraries/web/docket-kit/index.js';

const RS = String.raw`(?:₹|rs\.?|inr|rupees)\s*`;
const SUM = String.raw`(\d[\d,]*(?:\.\d+)?)\s*(?:/-)?\s*(lakhs?|lacs?|crores?|cr\b)?`;
const re = (s) => new RegExp(s, 'giu');

// Each gives the first place that says it. `amount` groups are read as rupees.
const FIND = [
  // GeM's bid documents give these in a table, without the word rupees.
  { id: 'turnover', title: 'Yearly turnover', re: re(String.raw`\bminimum average annual turnover of the bidder\b(?: ?\([^)]*\))?[ :]*(\d[\d,]*(?:\.\d+)?) ?(lakhs?|crores?)`), amount: true },
  { id: 'years', title: 'Years of experience', re: re(String.raw`\byears of past experience required for (?:the )?same ?\/ ?similar service[ :]*(\d{1,2})\b`), count: true },
  { id: 'emd', title: 'Bid security (EMD)', re: re(String.raw`\bEMD amount[ :]*(\d[\d,]*)()`), amount: true },
  { id: 'emd', title: 'Bid security (EMD)', re: re(String.raw`\b(?:EMD|earnest money(?: deposit)?|bid security)\b[^₹]{0,120}?${RS}${SUM}`), amount: true },
  { id: 'fee', title: 'Tender fee', re: re(String.raw`\b(?:tender|bid document|document|processing)\s+(?:fee|cost)\b[^₹]{0,80}?${RS}${SUM}`), amount: true },
  { id: 'turnover', title: 'Yearly turnover', re: re(String.raw`\bturn-?\s?over\b[^₹]{0,200}?${RS}${SUM}`), amount: true },
  { id: 'turnover', title: 'Yearly turnover', re: re(String.raw`\bturn-?\s?over\b.{0,160}?(\d{1,3})\s*(?:%|per ?cent)`), share: true },
  { id: 'similar', title: 'Similar work done', re: re(String.raw`\bsimilar\s+(?:nature\s+of\s+)?(?:works?|services?|contracts?|jobs?)\b[^₹]{0,200}?${RS}${SUM}`), amount: true },
  { id: 'years', title: 'Years of experience', re: re(String.raw`\b(\d{1,2})\s*(?:\([a-z ]+\)\s*)?years?.{0,40}?\bexperience\b`), count: true },
  { id: 'years', title: 'Years of experience', re: re(String.raw`\bexperience\b.{0,60}?\b(\d{1,2})\s*(?:\([a-z ]+\)\s*)?years?\b`), count: true },
  { id: 'validity', title: 'Bid stays valid for', re: re(String.raw`\bvalid(?:ity)?\b.{0,80}?\b(\d{2,3})\s*(?:\([a-z ]+\)\s*)?days\b`), count: true },
];

// Papers and forms that apply only if the tender asks. The ids are the checklist's.
const MENTIONS = [
  ['epf', String.raw`\b(?:EPFO?|provident fund)\b`], ['esi', String.raw`\b(?:ESIC?|employees'? state insurance)\b`],
  ['labour', String.raw`\blabou?r\s+(?:licen[cs]e|registration|department)\b|\bcontract labou?r\b`],
  ['udyam', String.raw`\b(?:udyam|MSMEs?|MSEs?|micro and small)\b`], ['startup', String.raw`\bstart-?\s?ups?\b`],
  ['form-1.3', String.raw`\bforeign principals?\b`], ['form-8', String.raw`\bintegrity pact\b`],
].map(([id, s]) => ({ id, re: re(s) }));

// Papers that tenders ask for and the usual list doesn't hold.
const MORE = [
  ['ISO certificate', String.raw`\bISO[\s:-]?\d{4,5}\b`], ['Solvency certificate', String.raw`\bsolvency certificate\b`],
  ['Audited balance sheets', String.raw`\baudited (?:balance sheets?|financial statements?|accounts)\b`],
  ['Income tax returns', String.raw`\b(?:income tax returns?|IT returns?|ITRs?)\b`], ['Affidavit of not being blacklisted', String.raw`\b(?:blacklist|black-list|debarred?)\w*\b`],
  ['Trade licence', String.raw`\btrade licen[cs]e\b`], ['Power of attorney', String.raw`\bpower of attorney\b`], ['Work orders and completion certificates', String.raw`\bcompletion certificates?\b`],
  ['Electrical contractor licence', String.raw`\belectrical (?:contractor'?s? )?licen[cs]e\b`],
].map(([title, s]) => ({ title, re: re(s) }));

const around = (text, at, length) => {
  const from = text.lastIndexOf(' ', Math.max(0, at - 30)) + 1;
  const to = text.indexOf(' ', Math.min(text.length, at + length + 20));
  return text.slice(from, to < 0 ? undefined : to).trim().slice(0, 260);
};

const STAFF = /\b(personnel|staff|specialists?|engineers?|managers?|supervisors?|experts?|team leader|degree|diploma|graduates?|addressing issues)\b/i;
const BIDDER = /\b(bidders?|tenderers?|firms?|agency|agencies|company|contractors?|applicants?|service providers?)\b/i;

/** Splits at a full stop before a capital, but not after "Rs." or "No.". */
const END = /(?<!\b(?:[Rr][Ss]|RS|[Nn]os?|NO|Sl|INR|Ltd|LTD|Pvt|PVT|[Aa]pprox|M\/[Ss]|Dr|St|Cl|cl|[Vv]iz))\.\s+(?=\p{Lu})/gu;
function sentences(text) {
  const out = []; let at = 0;
  for (const m of text.matchAll(END)) { out.push({ at, text: text.slice(at, m.index + 1) }); at = m.index + m[0].length; }
  return [...out, { at, text: text.slice(at) }];
}

/**
 * [pages] are `[{ page, text }]`. Gives `{ facts: [{ id, title, value, share, page, quote }], mentions: [{ id, page,
 * quote }], more: [{ title, page, quote }] }`.
 */
export function readAsks(pages) {
  const facts = [], mentions = [], more = [];
  const flat = pages.map((p) => ({ page: p.page, text: p.text.replace(/\s+/g, ' ') }));
  const each = (find, on) => { for (const p of flat) for (const m of p.text.matchAll(find)) if (on(m, p) !== false) return; };
  // A figure belongs to the sentence that names it. Without this, a turnover given as a share takes the next clause's rupees.
  const within = (find, on) => { for (const p of flat) for (const s of sentences(p.text)) for (const m of s.text.matchAll(find)) if (on(m, p, s.at + m.index, s.text) !== false) return; };
  for (const f of FIND) {
    if (facts.some((x) => x.id === f.id)) continue;
    // Years asked of an engineer or a supervisor aren't asked of the company.
    within(f.re, (m, p, at, sentence) => {
      if (f.id === 'years' && STAFF.test(sentence) && !BIDDER.test(sentence)) return false;
      const value = f.amount ? money(`${m[1]} ${m[2] || ''}`) : m[1];
      // "Rs. 5" by itself is a clause number or a stray figure.
      if (!value || (f.amount && Number(value) < 100) || (f.count && !Number(value))) return false;
      facts.push({ id: f.id, title: f.title, value: f.share ? null : value, share: f.share ? Number(value) : null, page: p.page, quote: around(p.text, at, m[0].length) });
      return true;
    });
  }
  for (const x of MENTIONS) each(x.re, (m, p) => { mentions.push({ id: x.id, page: p.page, quote: around(p.text, m.index, m[0].length) }); });
  for (const x of MORE) each(x.re, (m, p) => { more.push({ title: x.title, page: p.page, quote: around(p.text, m.index, m[0].length) }); });
  return { facts, mentions, more };
}

/** The questions that matter to a bid and that the tender's text didn't answer. */
export const GAPS = { emd: 'Bid security (EMD)', turnover: 'Yearly turnover', years: 'Years of experience' };
export const gapsIn = (asks) => Object.keys(GAPS).filter((id) => !asks.facts.some((f) => f.id === id));
