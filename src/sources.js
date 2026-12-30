// Where tenders come from: the client's own provider, asked with the client's own key. The app is only the shell. It
// scrapes no portal and passes no captcha. What each provider allows is between it and its customer.
//
// A source is `{ id, name, about, site, asks: [{ id, label, secret, hint }], shape, ask(set, key, since, today) }`, where `ask`
// gives `{ url, options }` for one request and `shape` says where the tenders stand in the answer. `checked` says how far
// each has been tried, and the screen shows it.
import { money, moment, notice } from '../shared-libraries/web/docket-kit/index.js';

const q = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();
const dmy = (iso) => iso.split('-').reverse().join('-');
const daysAgo = (today, n) => new Date(Date.parse(today + 'T00:00Z') - n * 864e5).toISOString().slice(0, 10);
const json = { Accept: 'application/json' };

export const SOURCES = [
  {
    id: 'tendersapi', shell: true, name: 'TendersAPI', site: 'https://www.tendersapi.com/tenders-api/india',
    about: 'Says it covers GeM, the central portal, railways and state portals. Has free credits to start with.',
    checked: 'Built from its published guide. Not tried with a real key yet.',
    asks: [{ id: 'key', label: 'API key', secret: true }, { id: 'words', label: 'Words to look for', hint: 'street lighting' }],
    ask: (set, key, since, today) => ({
      url: 'https://api.tendersapi.com/v1/tenders',
      options: { method: 'POST', headers: { ...json, 'Content-Type': 'application/json', Authorization: `Bearer ${key.key}` },
        body: JSON.stringify({ country_iso: ['IN'], format: 'details', keyword: set.words || undefined, from: dmy(since), to: dmy(today), page: 1, rows: 100, orderby: 'id', sortby: 'desc' }) },
    }),
    rows: (a) => a.data, failed: (a) => (a.success === false ? a.message || 'It refused the request.' : null),
    read: (r) => ({ title: r.title, reference: r.tender_notice_no, issuer: r.purchaser_name, place: r.purchaser_address, category: r.notice_type, value: r.currency === 'INR' || !r.currency ? r.tender_value : null, closes: r.closing_date, link: r.notice_document }),
  },
  {
    id: 'tenderpulse', shell: true, name: 'TenderPulse', site: 'https://www.tenderpulse.co.in/api/docs',
    about: 'GeM bids only. Without a key it gives sample tenders.',
    checked: 'Built from its published guide. Not tried with a real key yet.',
    asks: [{ id: 'key', label: 'API key', secret: true, optional: true }, { id: 'words', label: 'Words to look for', hint: 'LED lights' }],
    ask: (set, key) => ({ url: 'https://www.tenderpulse.co.in/api/v1/tenders?' + q({ q: set.words, per_page: 100 }), options: { headers: key.key ? { ...json, Authorization: `Bearer ${key.key}` } : json } }),
    rows: (a) => a.results, sample: (a) => a.status === 'demo',
    read: (r) => ({ title: r.boq_title || r.items_full, reference: r.bid_no, issuer: r.department, place: [r.delivery_city, r.delivery_state || r.state].filter(Boolean).join(', '), category: 'GeM bid', value: r.estimated_value, closes: r.end_date, link: r.bid_doc_url }),
  },
  {
    id: 'tendersontime', name: 'TendersOnTime', site: 'https://www.tendersontime.com/tenders/api_documentation/',
    about: 'Gives one day at a time. You choose your words and places with them, not here.',
    checked: "Its guide doesn't name the fields of a tender, so the app works them out. Not tried with a real key yet.",
    asks: [{ id: 'user', label: 'User name' }, { id: 'key', label: 'API key', secret: true }],
    ask: (set, key, since, today) => ({ url: 'https://tmproject.tendersontime.org/tmpApi/tender-pull-json-tot.php?' + q({ username: set.user, key: key.key, date: today }), options: { headers: json } }),
    rows: (a) => a.data, failed: (a) => (a.status === 'error' ? a.message || 'It refused the request.' : null),
  },
  {
    id: 'worldbank', shell: true, name: 'World Bank', site: 'https://projects.worldbank.org/en/projects-operations/procurement',
    about: 'Open tenders in India that the World Bank pays for. Free, and needs no key.',
    checked: 'Tried with live tenders on 30 December 2026.',
    asks: [{ id: 'words', label: 'Words to look for', hint: 'irrigation' }],
    ask: (set) => ({ url: 'https://search.worldbank.org/api/v2/procnotices?' + q({ format: 'json', rows: 100, project_ctry_name: 'India', qterm: set.words, srt: 'submission_date', order: 'desc' }), options: { headers: json } }),
    rows: (a) => a.procnotices, skip: (r) => /award/i.test(r.notice_type || ''),
    read: (r) => ({
      title: r.bid_description || r.project_name, reference: r.bid_reference_no || r.id, issuer: r.contact_organization || r.project_name, place: 'India', category: r.notice_type,
      // The day and the hour come apart. The day's own time is always midnight and means nothing.
      closes: r.submission_deadline_date ? `${r.submission_deadline_date.slice(0, 10)} ${r.submission_deadline_time || ''}`.trim() : null,
      link: r.id ? `https://projects.worldbank.org/en/projects-operations/procurement-detail/${r.id}` : null, text: r.notice_text,
    }),
  },
  {
    id: 'practice', name: 'Example provider', site: null, practice: true, about: 'Made-up tenders, for practice only.', checked: 'Practice data.', asks: [],
    ask: () => ({ url: 'https://practice.invalid/tenders', options: {} }),
  },
  {
    id: 'other', name: 'Another provider', site: null,
    about: 'Any provider whose API answers a web address with JSON. Put {key}, {today} and {since} where they belong.',
    checked: 'The app works out the fields by their names. Look over the first tenders it brings.',
    asks: [
      { id: 'url', label: 'Address', hint: 'https://api.example.com/tenders?from={since}&key={key}' }, { id: 'header', label: 'Header that carries the key, if any', hint: 'Authorization' },
      { id: 'key', label: 'API key', secret: true, optional: true },
    ],
    ask: (set, key, since, today) => {
      const url = String(set.url || '').replaceAll('{key}', encodeURIComponent(key.key || '')).replaceAll('{today}', today).replaceAll('{since}', since);
      if (!/^https:\/\/[^/]+\.[^/]+/.test(url)) throw new Error('The address should start with https://');
      return { url, options: { headers: set.header && key.key ? { ...json, [set.header]: key.key } : json } };
    },
  },
];
export const sourceOf = (id) => SOURCES.find((s) => s.id === id);

// Field names that providers use, squeezed to letters, the likeliest first.
const NAMES = {
  title: ['title', 'tendertitle', 'worktitle', 'tenderbrief', 'brief', 'shortdescription', 'shortdesc', 'summary', 'nameofwork', 'workdescription', 'description', 'tenderdetails', 'itemsfull', 'subject'],
  reference: ['tenderid', 'tendernoticeno', 'tenderno', 'tendernumber', 'tenderrefno', 'refno', 'referenceno', 'referencenumber', 'reference', 'bidno', 'bidnumber', 'nitno', 'totid', 'noticeid', 'id'],
  issuer: ['organisation', 'organization', 'organisationname', 'organizationname', 'purchaser', 'purchasername', 'authority', 'authorityname', 'buyer', 'buyername', 'agency', 'agencyname', 'department', 'departmentname', 'company', 'companyname', 'issuer'],
  place: ['location', 'worklocation', 'place', 'city', 'district', 'state', 'statename', 'region'],
  category: ['category', 'tendercategory', 'productcategory', 'sector', 'noticetype', 'tendertype'],
  value: ['tendervalue', 'estimatedvalue', 'estimatedcost', 'tenderamount', 'estcost', 'value', 'amount'],
  closes: ['closingdate', 'closedate', 'deadline', 'deadlinedate', 'duedate', 'bidsubmissionenddate', 'submissiondeadline', 'submissiondeadlinedate', 'lastdate', 'enddate', 'bidenddate', 'closingon'],
  opens: ['openingdate', 'bidopeningdate', 'opendate'],
  link: ['url', 'link', 'tenderurl', 'detailurl', 'noticeurl', 'noticedocument', 'documenturl', 'biddocurl'],
};
const squeeze = (k) => k.toLowerCase().replace(/[^a-z]/g, '');
const words = (v) => (v == null || typeof v === 'object' ? null : String(v).replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim() || null);

function guess(row) {
  const by = new Map(Object.entries(row).map(([k, v]) => [squeeze(k), v]));
  return Object.fromEntries(Object.entries(NAMES).map(([part, names]) => [part, names.map((n) => words(by.get(n))).find(Boolean) ?? null]));
}

/** The longest list of records in an answer whose shape isn't known. */
function longest(a, depth = 0) {
  if (Array.isArray(a)) return a.length && a.every((x) => x && typeof x === 'object' && !Array.isArray(x)) ? a : [];
  if (!a || typeof a !== 'object' || depth > 3) return [];
  return Object.values(a).map((v) => longest(v, depth + 1)).reduce((x, y) => (y.length > x.length ? y : x), []);
}

/** A date from a feed. Unlike a person's, it may carry seconds, a T or a zone. A time in UTC is moved to India's. */
export function feedTime(v) {
  const t = words(v);
  if (!t) return null;
  const m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(?::\d\d(?:\.\d+)?)?\s*(Z|[+-]\d\d:?\d\d)?$/.exec(t);
  if (!m) return moment(t);
  if (m[3] && m[2] !== '00:00') return new Date(Date.parse(t.replace(' ', 'T')) + 5.5 * 36e5).toISOString().slice(0, 16);
  return moment(`${m[1]} ${m[2]}`);
}
const amount = (v) => { const t = words(v); const m = t && (money(t) ?? money(t.replace(/[^\d.,a-z ]/gi, ''))); return m && Number(m) > 0 ? m : null; };

/** The tenders in a provider's answer. */
export function readAnswer(source, answer) {
  const rows = (source.rows && Array.isArray(source.rows(answer)) ? source.rows(answer) : longest(answer)).filter((r) => r && typeof r === 'object' && !source.skip?.(r));
  return rows.flatMap((row) => {
    const p = source.read ? source.read(row) : guess(row);
    const title = words(p.title) ?? words(p.reference);
    if (!title) return [];
    const link = /^https:\/\//.test(p.link || '') ? String(p.link) : null;
    return [{
      notice: notice({ title: title.slice(0, 400), reference: words(p.reference), issuer: words(p.issuer), place: words(p.place), category: words(p.category), value: amount(p.value), closes: feedTime(p.closes), opens: feedTime(p.opens), link, seenIn: source.name }),
      text: p.text ? words(p.text.replace(/<br\s*\/?>|<\/(p|div|tr|li)>/gi, ' . ')) : null,
    }];
  });
}

export class SourceError extends Error {}

/**
 * Looks for tenders. [fetcher] is the browser's fetch, or the shell's where a provider won't answer a browser. No message
 * ever holds the address or the key.
 */
export async function look(source, set, key, { since, today, fetcher, inShell }) {
  for (const a of source.asks) if (!a.optional && a.id !== 'words' && a.id !== 'header' && !(a.secret ? key[a.id] : set[a.id])) throw new SourceError(`${source.name} needs your ${a.label.toLowerCase().replace(/^api/, 'API')}.`);
  let request, response;
  try { request = source.ask(set, key, since || daysAgo(today, 7), today); } catch (e) { throw new SourceError(e.message); }
  try { response = await fetcher(request.url, { ...request.options, credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(45000) }); } catch (e) {
    if (e?.name === 'TimeoutError') throw new SourceError(`${source.name} took too long to answer. Try again in a while.`);
    // A browser gives no reason when a provider doesn't allow it. The installed app asks from outside the browser.
    throw new SourceError(inShell ? `${source.name} can't be reached. Check the internet connection.` : `${source.name} can't be reached from a browser. You may be offline, or it may only answer the desktop or Android app.`);
  }
  if (response.status === 401 || response.status === 403) throw new SourceError(`${source.name} didn't accept the key.`);
  if (response.status === 429) throw new SourceError(`${source.name} says you've used up your requests for now.`);
  if (!response.ok) throw new SourceError(`${source.name} answered with an error (${response.status}).`);
  let answer;
  try { answer = JSON.parse(await response.text()); } catch { throw new SourceError(`${source.name} answered with something that isn't JSON.`); }
  const failed = source.failed?.(answer);
  // A provider's own message could repeat the key back.
  if (failed) throw new SourceError(`${source.name} says: ${Object.values(key).filter(Boolean).reduce((s, k) => s.replaceAll(k, '•••'), String(failed)).slice(0, 160)}`);
  return { found: readAnswer(source, answer), sample: !!source.sample?.(answer) };
}
