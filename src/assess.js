// Whether to bid, worked out from the rule, the company's file, what the tender asks, and past bids. Each line says why.
import { match, daysBetween, plain } from '../shared-libraries/web/docket-kit/index.js';

export const rupees = (v) => '₹' + Number(v).toLocaleString('en-IN');
const line = (state, say, from) => ({ state, say, page: from?.page ?? null, quote: from?.quote ?? null, by: from?.by ?? null });

/** What the turnover must be in rupees, or null when it is a share of a value the notice doesn't give. */
const needed = (f, value) => (f.share ? (value ? String(Math.round(Number(value) * f.share / 100)) : null) : f.value);

/** Results of finished bids like this one: the same issuer, else none. */
export function past(records, notice) {
  const same = records.tenders.filter((t) => t.notice !== notice && plain(t.notice.issuer) && plain(t.notice.issuer) === plain(notice.issuer) && t.bid?.result);
  return { won: same.filter((t) => t.bid.result === 'won').length, of: same.filter((t) => t.bid.result === 'won' || t.bid.result === 'lost').length };
}

/**
 * Gives `{ lean, lines }`. A line's state is 'good', 'bad' or 'ask'. The lean is 'bid' when nothing stands against it,
 * 'pass' when something does, and 'look' when a person has to find something out first. It is never the decision.
 */
export function assess(records, tender, today) {
  const { notice } = tender, { company } = records;
  const fit = match(notice, records.rule, today);
  const lines = [...fit.against.map((s) => line('bad', s)), ...fit.unknown.map((s) => line('ask', s)), ...fit.because.map((s) => line('good', s))];
  const asks = tender.asks;
  const fact = (id) => asks?.facts.find((f) => f.id === id);
  if (!asks) lines.push(line('ask', "The tender document isn't here yet, so its conditions aren't checked."));

  const turnover = fact('turnover');
  if (turnover) {
    const must = needed(turnover, notice.value);
    if (!must) lines.push(line('ask', `It asks for a turnover of ${turnover.share}% of a value that the notice doesn't give.`, turnover));
    else if (!company.turnover) lines.push(line('ask', `It asks for a turnover of ${rupees(must)}. Yours isn't in your company file.`, turnover));
    else if (Number(company.turnover) >= Number(must)) lines.push(line('good', `Your turnover of ${rupees(company.turnover)} meets the ${rupees(must)} it asks for.`, turnover));
    else lines.push(line('bad', `It asks for a turnover of ${rupees(must)}, and yours is ${rupees(company.turnover)}.`, turnover));
  }
  const years = fact('years');
  if (years) {
    const have = company.started ? Math.floor(daysBetween(company.started, today) / 365.25) : null;
    if (have === null) lines.push(line('ask', `It asks for ${years.value} years of experience. Your start date isn't in your company file.`, years));
    else if (have >= Number(years.value)) lines.push(line('good', `It asks for ${years.value} years of experience, and your company is ${have} years old.`, years));
    else lines.push(line('bad', `It asks for ${years.value} years of experience, and your company is ${have} ${have === 1 ? 'year' : 'years'} old.`, years));
  }
  const similar = fact('similar');
  if (similar) {
    if (!company.largest) lines.push(line('ask', `It asks for similar work of ${rupees(similar.value)}. Yours isn't in your company file.`, similar));
    else if (Number(company.largest) >= Number(similar.value)) lines.push(line('good', `Your largest similar work, ${rupees(company.largest)}, covers the ${rupees(similar.value)} it asks for.`, similar));
    else lines.push(line('ask', `It asks for similar work of ${rupees(similar.value)}, and your largest is ${rupees(company.largest)}. Check whether several works can count together.`, similar));
  }
  const emd = fact('emd');
  if (emd) {
    const small = records.papers.some((p) => p.kind === 'udyam' && !(p.validUntil < today));
    lines.push(line(small ? 'good' : 'ask', small ? `It asks for a bid security of ${rupees(emd.value)}. Micro and small enterprises are often excused, so check its clause.` : `It asks for a bid security of ${rupees(emd.value)}.`, emd));
  }
  const good = notice.closes?.slice(0, 10) ?? today;
  for (const m of asks?.mentions ?? []) {
    if (!['epf', 'esi', 'labour'].includes(m.id)) continue;
    const name = { epf: 'EPF registration', esi: 'ESI registration', labour: 'labour registration' }[m.id];
    const held = records.papers.some((p) => p.kind === m.id && !(p.validUntil < good));
    lines.push(held ? line('good', `It mentions ${name}, and yours is in your papers.`, m) : line('ask', `It mentions ${name}, and there is none in your papers that lasts to the closing date.`, m));
  }
  const before = past(records, notice);
  if (before.of) lines.push(line('good', `You won ${before.won} of ${before.of} finished ${before.of === 1 ? 'bid' : 'bids'} with this buyer.`));
  const lean = lines.some((l) => l.state === 'bad') ? 'pass' : lines.some((l) => l.state === 'ask') ? 'look' : 'bid';
  return { lean, lines };
}
