// What the app has learned from the bids kept in it, as rule changes that a person accepts or declines. It counts what
// was decided and why. It trains nothing, and it changes nothing by itself.
import { mentions, wordsOf, match, INDIA_SERVICES } from '../shared-libraries/web/docket-kit/index.js';
import { rupees } from './assess.js';

/** Why somebody passes on a tender. The reason is what a rule can learn from. */
export const REASONS = {
  work: 'Not our kind of work', place: 'Wrong place', big: 'Too big', small: 'Too small', time: 'Too little time', terms: "Can't meet its terms", other: 'Something else',
};
const PLAIN = new Set(('a an and at by for from in into is it of on or per the to with under various other others any all new no nos not as be its during including providing provision supply supplying work works '
  + 'service services tender tenders bid contract contracts hiring selection agency project government india office department years year months month period annual rate basis phase stage district block etc along through various').split(' '));
const MANY = 2; // how often something has to happen before it is worth a suggestion

const terms = (title) => {
  const w = title.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const good = (x) => x.length > 3 && !PLAIN.has(x) && !/\d/.test(x);
  return new Set([...w.filter(good), ...w.slice(1).flatMap((x, i) => (good(w[i]) && good(x) ? [`${w[i]} ${x}`] : []))]);
};
/** The words that most of [some] titles share and none of [others] has, the longest first. */
function shared(some, others) {
  const count = new Map();
  for (const t of some) for (const x of terms(t.notice.title)) count.set(x, (count.get(x) || 0) + 1);
  return [...count].filter(([x, n]) => n >= MANY && !others.some((t) => mentions(wordsOf(t.notice), x)))
    .sort((a, b) => b[1] - a[1] || b[0].length - a[0].length).map(([word, n]) => ({ word, n }));
}

/** Suggestions, `[{ id, say, why }]`, the ones already accepted or declined left out. */
export function suggestions(records) {
  const { rule, learned } = records, out = [];
  const add = (id, say, why) => { if (!learned.declined.includes(id) && !learned.accepted.some((a) => a.id === id)) out.push({ id, say, why }); };
  const bids = records.tenders.filter((t) => t.bid?.decision === 'bid');
  const passed = (reason) => records.tenders.filter((t) => t.bid?.decision === 'pass' && t.bid.reason === reason);

  const word = shared(passed('work'), bids).find((x) => !rule.noneOf.some((r) => mentions(x.word, r)));
  if (word) add(`without:${word.word}`, `Leave out tenders that mention “${word.word}”`, `You passed on ${word.n} of them as not your kind of work, and have bid for none.`);

  if (rule.anyOf.length) {
    const missed = bids.filter((t) => !rule.anyOf.some((w) => mentions(wordsOf(t.notice), w)));
    const found = shared(missed, [])[0];
    if (found) add(`with:${found.word}`, `Look for “${found.word}” too`, `You bid for ${found.n} tenders that mention it, and none of your words found them.`);
  }

  const late = passed('time').map((t) => t.bid.daysLeft).filter((d) => d !== null && d !== undefined);
  if (late.length >= MANY) {
    const most = Math.max(...late), least = Math.min(...bids.map((t) => t.bid.daysLeft ?? Infinity));
    if (most + 1 > rule.minDaysLeft && most < least) add(`days:${most + 1}`, `Show only tenders with at least ${most + 1} days left`, `You passed on ${late.length} for lack of time, the longest with ${most} ${most === 1 ? 'day' : 'days'} left.`);
  }

  const values = (list) => list.map((t) => Number(t.notice.value)).filter(Boolean);
  const big = values(passed('big'));
  if (big.length >= MANY) {
    const from = Math.min(...big), most = Math.max(0, ...values(bids));
    if (from > most && !(rule.upTo && Number(rule.upTo) < from)) add(`upTo:${from - 1}`, `Leave out tenders of ${rupees(from)} and more`, `You passed on ${big.length} as too big, and your bids stop at ${most ? rupees(most) : 'less'}.`);
  }
  const small = values(passed('small'));
  if (small.length >= MANY) {
    const to = Math.max(...small), least = Math.min(Infinity, ...values(bids));
    if (to < least && !(rule.from && Number(rule.from) > to)) add(`from:${to + 1}`, `Leave out tenders of ${rupees(to)} and less`, `You passed on ${small.length} as too small, and have bid for none of that size.`);
  }

  if (!rule.places.length && passed('place').length >= MANY) {
    const places = [...new Set(bids.map((t) => t.notice.place).filter(Boolean))];
    if (places.length && !passed('place').some((t) => places.some((p) => mentions(t.notice.place, p)))) add(`places:${places.sort().join('|')}`, `Look only in ${places.join(', ')}`, `You passed on ${passed('place').length} tenders elsewhere, and all your bids are there.`);
  }

  const own = new Map();
  for (const t of records.tenders) for (const x of t.docket?.own ?? []) own.set(x, (own.get(x) || 0) + 1);
  for (const [x, n] of own) if (n >= MANY && !learned.usual.includes(x)) add(`usual:${x}`, `Put “${x}” in every new docket`, `You added it by hand to ${n} dockets.`);

  const started = records.tenders.filter((t) => t.docket && t.bid?.steps.some((s) => s.step === 'check' && s.output.passed));
  const off = new Map();
  for (const t of started) for (const x of t.docket.notNeeded) off.set(x, (off.get(x) || 0) + 1);
  for (const [x, n] of off) if (n >= 3 && n === started.length && !learned.skip.includes(x)) add(`skip:${x}`, `Leave “${INDIA_SERVICES.items.find((i) => i.id === x)?.title ?? x}” out of new dockets`, `None of your last ${n} dockets needed it.`);
  return out;
}

/** The records with the suggestion [id] taken up. */
export function accept(records, id, at) {
  const cut = id.indexOf(':'), kind = id.slice(0, cut), what = id.slice(cut + 1);
  const { rule, learned } = records;
  const said = suggestions(records).find((s) => s.id === id)?.say ?? id;
  const next = { ...records, learned: { ...learned, accepted: [...learned.accepted, { id, say: said, at, before: { rule, usual: learned.usual, skip: learned.skip } }] } };
  if (kind === 'without') {
    // A word can't be both wanted and unwanted. The last wanted word stays, because an empty list allows anything.
    const left = rule.anyOf.filter((w) => w.toLowerCase() !== what);
    next.rule = { ...rule, anyOf: left.length ? left : rule.anyOf, noneOf: [...rule.noneOf, what] };
  }
  else if (kind === 'with') next.rule = { ...rule, anyOf: [...rule.anyOf, what] };
  else if (kind === 'days') next.rule = { ...rule, minDaysLeft: Number(what) };
  else if (kind === 'upTo') next.rule = { ...rule, upTo: what };
  else if (kind === 'from') next.rule = { ...rule, from: what };
  else if (kind === 'places') next.rule = { ...rule, places: what.split('|') };
  else if (kind === 'usual') next.learned.usual = [...learned.usual, what];
  else if (kind === 'skip') next.learned.skip = [...learned.skip, what];
  else throw new Error(`no such suggestion: ${id}`);
  return next;
}

export const decline = (records, id) => ({ ...records, learned: { ...records.learned, declined: [...records.learned.declined, id] } });

/** Takes back the latest change that was accepted, and won't suggest it again. */
export function takeBack(records) {
  const last = records.learned.accepted.at(-1);
  if (!last) return records;
  return { ...records, rule: last.before.rule, learned: { ...records.learned, usual: last.before.usual, skip: last.before.skip, accepted: records.learned.accepted.slice(0, -1), declined: [...records.learned.declined, last.id] } };
}

/** How many open tenders [records] would show, so a person can see what a change does before taking it. */
export const shownNow = (records, today) => records.tenders.filter((t) => !t.hidden && !t.bid?.decision && match(t.notice, records.rule, today).fits).length;
