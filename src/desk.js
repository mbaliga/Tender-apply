// What a person can do in the app. The screens call this and nothing else.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { addNotices, keyOf, notice, match, daysBetween, docketStatus, money, check, FilledForm, INDIA_SERVICES } from '../shared-libraries/web/docket-kit/index.js';
import { COMPANY, listFor, newDocket, ownId, readRecords } from './records.js';
import { readFile, noticesIn, Unreadable } from './read.js';
import { readAsks, gapsIn } from './asks.js';
import { assess, rupees } from './assess.js';
import * as bid from './bid.js';
import * as learn from './learn.js';
import { look, sourceOf, SourceError } from './sources.js';
import { ask, AiError, spentThisMonth } from './ai.js';
import { openForm, planFor, labelKey } from './forms.js';
import { safeName } from './store.js';

/** Something the person has to put right. The message is for them to read. */
export class Refused extends Error {}
const known = (e) => e instanceof Refused || e instanceof Unreadable || e instanceof SourceError || e instanceof AiError;
export const saying = (e) => (known(e) ? e.message : null);

const pad = (n) => String(n).padStart(2, '0');
export const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const COVER = { ELIGIBILITY: '1 Eligibility', TECHNICAL: '2 Technical', DECLARATIONS: '3 Declarations', FINANCIAL: '4 Financial' };
const sha = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');
const longDay = (iso) => new Date(iso.slice(0, 10) + 'T00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export const longTime = (iso) => { const h = +iso.slice(11, 13); return iso.slice(11, 16) === '00:00' ? longDay(iso) : `${longDay(iso)}, ${h % 12 || 12}:${iso.slice(14, 16)} ${h < 12 ? 'am' : 'pm'}`; };

export class Desk {
  /** [tools]: `{ pdfjs, scan, fetch, inShell }`. */
  constructor(store, tools = {}, now = () => new Date()) { this.store = store; this.tools = tools; this.now = now; }
  get records() { return this.store.records; }
  get today() { return dayOf(this.now()); }
  get at() { return this.now().toISOString(); }

  find(key) { const t = this.records.tenders.find((x) => keyOf(x.notice) === key); if (!t) throw new Refused("That tender isn't here any more."); return t; }
  /** Changes one tender. Two changes to it at once can't lose each other, since each starts from what is kept. */
  #tender(key, how) {
    return this.store.change((r) => {
      if (!r.tenders.some((t) => keyOf(t.notice) === key)) throw new Refused("That tender isn't here any more.");
      return { ...r, tenders: r.tenders.map((t) => (keyOf(t.notice) === key ? how(t, r) : t)) };
    });
  }
  #docket(key, how) { return this.#tender(key, (t) => ({ ...t, docket: how(t.docket ?? newDocket()) })); }

  // Tenders coming in

  /** Adds what came in, `[{ notice, text }]`, and says what that did. */
  async take(found, sample = false) {
    let said = '';
    const touched = [];
    await this.store.change((r) => {
      const before = new Map(r.tenders.map((t) => [keyOf(t.notice), t]));
      const added = addNotices(r.tenders.map((t) => t.notice), found.map((f) => f.notice));
      said = [added.added.length && `${added.added.length} new`, added.changed.size && `${added.changed.size} changed`].filter(Boolean).join(', ') || 'Nothing new';
      const texts = new Map(found.filter((f) => f.text).map((f) => [keyOf(f.notice), f.text]));
      return { ...r, tenders: added.all.map((n) => {
        const key = keyOf(n), old = before.get(key), fresh = added.changed.get(key);
        const text = texts.get(key);
        if (!old) return { notice: n, changes: [], hidden: false, docs: [], asks: text ? readAsks([{ page: 1, text }]) : null, docket: null, bid: null, ...(sample && { sample }) };
        if (fresh) touched.push(key);
        // A changed tender comes back into view, even one that was put away.
        return fresh || old.notice !== n ? { ...old, notice: n, changes: [...old.changes, ...(fresh ?? []).map((c) => ({ ...c, at: this.at }))], hidden: old.hidden && !fresh } : old;
      }) };
    });
    // A change to a tender that was already checked sends its bid back, so nobody hands over yesterday's docket.
    for (const key of touched) if (['submit', 'approve'].includes(this.find(key).bid?.waiting)) await this.#back(key, 'prepare', 'The tender changed');
    return said;
  }

  async addText(text, from = 'pasted text') { const found = noticesIn(from, { pages: [{ page: 1, text }] }); if (!found.length) throw new Refused('I found no tender in it. Type it in instead.'); return this.take(found.map((n) => ({ notice: n }))); }

  async addFile(name, bytes) {
    const read = await this.#read(name, bytes);
    const found = noticesIn(name, read);
    if (!found.length) throw new Refused(`I found no tender in ${name}. Type it in, then add this file to it.`);
    const said = await this.take(found.map((n) => ({ notice: n })));
    // A tender's own document stays with it. An alert that lists several doesn't belong to one of them.
    if (found.length === 1 && !read.mail) await this.#document(keyOf(found[0]), name, bytes, read);
    return said;
  }
  async #read(name, bytes) { try { return await readFile(name, bytes, this.tools); } catch (e) { if (e instanceof Unreadable) throw new Refused(`${name}: ${e.message}`); throw e; } }

  /** Adds a tender's own document, and reads what it asks for. */
  async addDocument(key, name, bytes) { this.find(key); await this.#document(key, name, bytes, await this.#read(name, bytes)); return 'Read'; }
  async #document(key, name, bytes, read) {
    const file = await this.store.keep(name, bytes);
    const pages = read.pages.map((p) => ({ page: p.page, text: p.text }));
    await this.store.keep(`${file}.words.json`, new TextEncoder().encode(JSON.stringify(pages)));
    const asks = readAsks(pages);
    const with_ = (list, id) => list.map((x) => ({ ...x, file: id }));
    await this.#tender(key, (t) => {
      const old = t.asks ?? { facts: [], mentions: [], more: [] };
      const join = (a, b, by) => [...a, ...b.filter((x) => !a.some((y) => y[by] === x[by]))];
      return { ...t, docs: [...(t.docs ?? []), { file, pages: pages.length, scanned: read.scanned }], asks: { facts: join(with_(asks.facts, file), old.facts, 'id'), mentions: join(with_(asks.mentions, file), old.mentions, 'id'), more: join(with_(asks.more, file), old.more, 'title') } };
    });
    // A bid that nobody has decided on is assessed again with what the document says.
    const t = this.find(key);
    if (t.bid && t.bid.waiting === 'decide') await this.#back(key, 'read', 'A document was added');
  }

  /** Saves a tender that the person typed or put right. [oldKey] is the one it replaces, or null. Gives its key. */
  async save(oldKey, v) {
    const s = (k) => (v[k] ?? '').trim() || null;
    if (!s('title')) throw new Refused('A tender needs a title.');
    const value = s('value') && money(s('value'));
    if (s('value') && !value) throw new Refused('The value should be an amount in rupees, like 12 lakh.');
    const next = (n) => ({ ...n, title: s('title'), reference: s('reference'), issuer: s('issuer'), place: s('place'), value: value || null, closes: s('closes')?.slice(0, 16) ?? null });
    const key = keyOf(next(notice({})));
    await this.store.change((r) => {
      const old = oldKey && r.tenders.find((t) => keyOf(t.notice) === oldKey);
      if (oldKey && !old) throw new Refused("That tender isn't here any more.");
      if (r.tenders.some((t) => t !== old && keyOf(t.notice) === key)) throw new Refused('That tender is already here.');
      const tender = old ? { ...old, notice: next(old.notice) } : { notice: next(notice({})), changes: [], hidden: false, docs: [], asks: null, docket: null, bid: null };
      return { ...r, tenders: old ? r.tenders.map((t) => (t === old ? tender : t)) : [...r.tenders, tender] };
    });
    return key;
  }
  hide(key, hidden) { return this.#tender(key, (t) => ({ ...t, hidden })); }
  fit(t) { return match(t.notice, this.records.rule, this.today); }
  daysLeft(t) { return t.notice.closes ? daysBetween(this.today, t.notice.closes) : null; }

  // Sources

  async setSource(id, on, set, key) {
    if (key && Object.values(key).some(Boolean)) await this.store.setKey(id, { ...(await this.store.key(id)), ...Object.fromEntries(Object.entries(key).filter(([, v]) => v)) });
    await this.store.change((r) => ({ ...r, sources: { ...r.sources, [id]: { ...r.sources[id], on, set: set ?? r.sources[id]?.set ?? {} } } }));
  }
  async forgetSource(id) { await this.store.dropKey(id); await this.store.change((r) => { const { [id]: _, ...rest } = r.sources; return { ...r, sources: rest }; }); }

  /** Starts with the daily list of real tenders, and asks for it again once half a day has passed. It needs no key and costs nothing. */
  async daily() {
    const { worldbank: s } = this.records.sources;
    if (!s && !this.records.tenders.length) await this.setSource('worldbank', true, {});
    else if (!s?.on || (s.ok && this.now() - new Date(s.tried) < 12 * 36e5)) return [];
    return this.look('worldbank');
  }

  /** Looks at one source, or at every one that is on. Gives a sentence for each. */
  async look(only = null) {
    const said = [];
    for (const [id, s] of Object.entries(this.records.sources)) {
      if (only ? id !== only : !s.on) continue;
      const source = sourceOf(id);
      let say, ok = true, as = s.asOf ?? null;
      try {
        const { found, sample, asOf } = await look(source, s.set ?? {}, await this.store.key(id), { since: s.looked?.slice(0, 10), today: this.today, fetcher: this.tools.fetch, inShell: this.tools.inShell, home: this.tools.home });
        if (asOf) as = asOf;
        const open = found.filter((f) => !f.notice.closes || f.notice.closes.slice(0, 10) >= this.today);
        const did = open.length ? await this.take(open, sample) : 'Nothing new';
        say = `${found.length} read, ${did.toLowerCase()}${sample ? '. These are its samples, not real tenders' : ''}`;
      } catch (e) { say = saying(e) ?? 'It answered in a way the app can\'t read.'; ok = false; if (!known(e)) console.error(e?.name); }
      await this.store.change((r) => ({ ...r, sources: { ...r.sources, [id]: { ...r.sources[id], said: say, ok, tried: this.at, ...(as && { asOf: as }), ...(ok && { looked: this.at }) } } }));
      said.push({ id, name: source.name, say, ok });
    }
    return said;
  }

  // What they bid for, and what it learned

  async setRule(v) {
    const sum = (x) => { if (!x?.trim()) return null; const m = money(x); if (!m) throw new Refused('A value should be an amount in rupees, like 12 lakh.'); return m; };
    const rule = { anyOf: v.anyOf, noneOf: v.noneOf, places: v.places, from: sum(v.from), upTo: sum(v.upTo), minDaysLeft: Math.max(0, Number(v.minDaysLeft) || 0) };
    if (rule.from && rule.upTo && Number(rule.from) > Number(rule.upTo)) throw new Refused('The lowest value is above the highest.');
    await this.store.change((r) => ({ ...r, rule }));
  }
  suggestions() { return learn.suggestions(this.records).map((s) => ({ ...s, now: learn.shownNow(this.records, this.today), then: learn.shownNow(learn.accept(this.records, s.id, this.at), this.today) })); }
  accept(id) { return this.store.change((r) => learn.accept(r, id, this.at)); }
  decline(id) { return this.store.change((r) => learn.decline(r, id)); }
  takeBack() { return this.store.change(learn.takeBack); }
  forgetLabel(label) { return this.store.change((r) => { const { [label]: _, ...labels } = r.learned.labels; return { ...r, learned: { ...r.learned, labels } }; }); }

  // Company

  company() { return FilledForm.from(COMPANY, (id) => this.records.company[id]); }
  /** Nothing is saved while any answer is wrong. A blank one is removed. */
  async saveCompany(answers) {
    const good = {}, wrong = [];
    for (const f of COMPANY.fields) { if (!(f.id in answers) || !answers[f.id].trim()) continue; const c = check(f, answers[f.id]); if (c.ok) good[f.id] = c.value; else wrong.push(c.reason); }
    if (wrong.length) throw new Refused(wrong.join(' '));
    await this.store.change((r) => ({ ...r, company: { ...Object.fromEntries(Object.entries(r.company).filter(([k]) => !(k in answers))), ...good } }));
    await this.#reassess();
  }
  async addPaper(kind, title, name, bytes, validUntil) {
    const file = await this.store.keep(name, bytes);
    await this.store.change((r) => ({ ...r, papers: [...r.papers, { kind, title, file, validUntil: validUntil || null }] }));
    await this.#reassess();
  }
  /** Takes a paper off the list. Its file stays in the app. */
  get kinds() { return INDIA_SERVICES.items.filter((i) => i.kind === 'PAPER'); }
  dropPaper(file) { return this.store.change((r) => ({ ...r, papers: r.papers.filter((p) => p.file !== file) })); }
  /** Bids that nobody has decided on are assessed again when the company's file changes. */
  async #reassess() { for (const t of this.records.tenders) if (t.bid?.waiting === 'decide') await this.#back(keyOf(t.notice), 'assess', 'Your company file changed'); }

  // The bid

  /** Everything the app has read of a tender's documents, page by page. */
  async #words(t) { const all = []; for (const d of t.docs ?? []) { const b = await this.store.file(`${d.file}.words.json`); if (b) all.push(...JSON.parse(strFromU8(b))); } return all; }

  #work(key) {
    const now = () => this.find(key);
    return {
      read: async () => { const t = now(); const open = t.docs?.length ? gapsIn(t.asks ?? { facts: [] }) : []; return { open: open.length, gaps: open, found: t.asks?.facts.length ?? 0, documents: t.docs?.length ?? 0 }; },
      ai: async (done) => {
        const { ai } = this.records;
        const given = { settings: ai, key: await this.store.key('ai'), pages: await this.#words(now()), open: done.read.gaps, today: this.today, fetcher: this.tools.aiFetch ?? this.tools.fetch };
        let out;
        // AI that fails leaves its questions open and never holds up a bid.
        try { out = await (this.tools.ask ?? ask)(given); } catch (e) { if (!(e instanceof AiError)) console.error(e?.name); return { cents: 0, facts: 0, note: saying(e) ?? "AI couldn't be asked." }; }
        const month = this.today.slice(0, 7);
        await this.store.change((r) => ({ ...r, ai: { ...r.ai, spent: { ...r.ai.spent, [month]: spentThisMonth(r.ai, this.today) + out.cents } } }));
        await this.#tender(key, (t) => ({ ...t, asks: { ...t.asks, facts: [...t.asks.facts, ...out.facts] } }));
        return { cents: out.cents, facts: out.facts.length, dropped: out.dropped, model: out.model, pages: out.pages, note: out.note ?? null };
      },
      assess: async () => assess(this.records, now(), this.today),
      check: async () => { const s = this.status(now()); return { passed: s.readyForTheBidder, missing: s.blocking.map((x) => x.item.title) }; },
      pack: async () => { const { files } = await this.#gather(now()); return { files: await Promise.all(files.map(async (f) => ({ name: f.path, sha256: await sha(f.bytes) }))) }; },
      learn: async () => ({ suggestions: learn.suggestions(this.records).map((s) => s.say) }),
    };
  }

  /** Runs the bid's process as far as it goes without the person. */
  async #go(key) {
    const t = this.find(key), kept = t.bid?.steps ?? [];
    const process = t.bid?.process ?? this.records.process;
    const w = await bid.walk(process, kept, this.#work(key), () => this.at);
    await this.#tender(key, (x) => ({ ...x, bid: { ...x.bid, process, steps: w.steps, waiting: w.waiting, done: w.done, problem: w.problem } }));
    return this.find(key).bid;
  }
  async #back(key, step, why) {
    await this.#tender(key, (t) => {
      const b = bid.before(t.bid.steps, step);
      if (!b) return t;
      return { ...t, bid: { ...t.bid, steps: b.kept, undone: [...(t.bid.undone ?? []), { at: this.at, why, steps: b.undone }] } };
    });
    return this.#go(key);
  }

  /** Starts the process: reads, assesses, and stops for the decision. */
  startBid(key) { return this.find(key).bid?.steps ? this.find(key).bid : this.#go(key); }

  /** The person's answer to the step the bid waits at. */
  async answer(key, step, answer, more = {}) {
    const t = this.find(key);
    if (t.bid?.waiting !== step) throw new Refused('This bid has moved on. Look at where it stands now.');
    const with_ = {};
    if (step === 'decide') Object.assign(with_, { decision: answer, reason: answer === 'pass' ? more.reason ?? 'other' : null, daysLeft: this.daysLeft(t) });
    if (step === 'submit' && answer === 'no') with_.result = 'not submitted';
    if (step === 'result') Object.assign(with_, { result: answer, winning: more.winning ? money(more.winning) : null, note: more.note?.trim() || null });
    if (more.winning?.trim() && !with_.winning) throw new Refused('The winning price should be an amount in rupees.');
    if (step === 'approve' && !more.name?.trim()) throw new Refused('Say who looked at it.');
    await this.#tender(key, (x) => ({
      ...x, docket: step === 'decide' && answer === 'bid' ? x.docket ?? { ...newDocket(), notNeeded: this.#startOff(x) } : x.docket,
      bid: { ...x.bid, ...with_, steps: [...x.bid.steps, { step, at: this.at, by: more.name?.trim() || 'you', output: { answer, ...(with_.reason && { reason: with_.reason }) } }] },
    }));
    return this.#go(key);
  }
  /** What a new docket leaves out: what this company never needs, and what this tender's own document doesn't mention. */
  #startOff(t) {
    const off = new Set(this.records.learned.skip);
    if (t.docs?.length) for (const id of ['epf', 'esi', 'labour', 'form-1.3', 'form-8']) if (!t.asks.mentions.some((m) => m.id === id)) off.add(id);
    return [...off].filter((id) => !t.asks?.mentions.some((m) => m.id === id));
  }
  /** Takes back the latest [step] and all after it. What is undone stays in the bid's history. */
  async undo(key, step) {
    if (step === 'decide') await this.#tender(key, (t) => ({ ...t, bid: { ...t.bid, decision: null, reason: null, result: null } }));
    if (['submit', 'result', 'prepare'].includes(step)) await this.#tender(key, (t) => ({ ...t, bid: { ...t.bid, result: null, winning: null } }));
    return this.#back(key, step, 'You went back');
  }
  async setProcess(id, on) { await this.store.change((r) => ({ ...r, process: { ...r.process, [id]: on } })); }
  bpmn() { return bid.bpmn(this.records.process); }

  // The docket

  status(t) { return t.docket && docketStatus(listFor(t.docket, this.records.learned), this.records.papers, t.notice.closes?.slice(0, 10) ?? this.today, t.docket.checked, t.docket.notNeeded); }
  /** A change to the docket after it was checked sends the bid back to Prepare. */
  async #changed(key) { const w = this.find(key).bid?.waiting; if (w && ['approve', 'submit'].includes(w)) await this.#back(key, 'prepare', 'The docket changed'); }

  async setNeeded(key, item, needed) { await this.#docket(key, (d) => ({ ...d, notNeeded: needed ? d.notNeeded.filter((x) => x !== item) : [...d.notNeeded, item] })); await this.#changed(key); }
  async setChecked(key, item, on) {
    await this.#docket(key, (d) => { if (on && !d.files[item]) throw new Refused('Add the filled form first.'); return { ...d, checked: on ? [...new Set([...d.checked, item])] : d.checked.filter((x) => x !== item) }; });
    if (!on) await this.#changed(key);
  }
  async addOwn(key, title) { if (!title?.trim()) throw new Refused('Say what the tender asks for.'); await this.#docket(key, (d) => (d.own.includes(title.trim()) ? d : { ...d, own: [...d.own, title.trim()] })); await this.#changed(key); }
  async dropOwn(key, title) { const id = ownId(title); await this.#docket(key, (d) => ({ ...d, own: d.own.filter((x) => x !== title), checked: d.checked.filter((x) => x !== id), files: Object.fromEntries(Object.entries(d.files).filter(([k]) => k !== id)) })); }
  /** Puts a file with an item. One that was checked has to be checked again, since the file is another now. */
  async attach(key, item, name, bytes) {
    if (!listFor(this.find(key).docket ?? newDocket(), this.records.learned).items.some((i) => i.id === item)) throw new Refused('The docket has no such item.');
    const file = await this.store.keep(name, bytes);
    await this.#docket(key, (d) => ({ ...d, files: { ...d.files, [item]: file }, checked: d.checked.filter((x) => x !== item) }));
    await this.#changed(key);
  }

  /** Opens a tender's own form and works out what goes in each blank. */
  async openForm(name, bytes) { const form = await openForm(name, bytes, this.tools).catch((e) => { throw e instanceof Unreadable ? new Refused(`${name}: ${e.message}`) : e; }); if (!form.blanks.length) throw new Refused(`I found no blanks in ${name} that I can fill. Fill it by hand, then add it.`); return { name, form, plan: planFor(form, this.records) }; }
  /**
   * Fills the form and puts it with [item], still to be checked. [answers] are by blank. [taught] are the company details
   * that the person chose for blanks the app didn't know, and the app knows them from then on.
   */
  async fillForm(key, item, { name, form, plan }, answers, taught = {}) {
    const mine = Object.fromEntries(Object.entries(answers).filter(([id, v]) => v?.trim() && !plan.find((p) => p.id === id)?.theirs));
    const { bytes, left } = await form.fill(mine);
    const labels = Object.fromEntries(Object.entries(taught).filter(([, f]) => COMPANY.fields.some((x) => x.id === f)).map(([id, f]) => [labelKey(plan.find((p) => p.id === id).label), f]));
    if (Object.keys(labels).length) await this.store.change((r) => ({ ...r, learned: { ...r.learned, labels: { ...r.learned.labels, ...labels } } }));
    const dot = name.lastIndexOf('.');
    await this.attach(key, item, `${name.slice(0, dot)} filled${name.slice(dot)}`, bytes);
    return left;
  }

  /** The docket's files, a cover to a folder. */
  async #gather(t) {
    const s = this.status(t), files = [];
    if (!s) throw new Refused('Decide to bid first.');
    for (const { item, state, paper } of s.items) {
      if (state === 'NOT_NEEDED') continue;
      // Its own file for this tender comes before the one kept for every tender.
      const name = t.docket.files[item.id] ?? paper?.file;
      if (!name) continue;
      const bytes = await this.store.file(name);
      if (!bytes) throw new Refused(`The file for ${item.title} is gone: ${name}.`);
      files.push({ path: `${COVER[item.cover]}/${safeName(`${item.title.replace(/[:/]/g, ' ').replace(/\s+/g, ' ').slice(0, 50).trim()} - ${name}`)}`, bytes });
    }
    return { files, status: s };
  }
  async docketFolder(key) {
    const t = this.find(key), { files, status } = await this.#gather(t);
    const all = [...files, { path: 'Company answers.txt', bytes: strToU8(this.company().toText() + '\n') }, { path: 'Start here.txt', bytes: strToU8(this.#startHere(t, status)) }];
    return { name: safeName(`${this.today} ${t.notice.title.slice(0, 60)}`.replace(/\./g, ' ')).trim(), files: all, covers: Object.values(COVER) };
  }
  async docketZip(key) {
    const { name, files, covers } = await this.docketFolder(key);
    return { name: `${name}.zip`, bytes: zipSync({ ...Object.fromEntries(covers.map((c) => [`${name}/${c}/`, new Uint8Array()])), ...Object.fromEntries(files.map((f) => [`${name}/${f.path}`, f.bytes])) }) };
  }
  #startHere(t, s) {
    const n = t.notice, titles = (state) => s.items.filter((i) => i.state === state).map((i) => i.item.title);
    const part = (title, list) => (list.length ? ['', title, ...list.map((l) => `- ${l}`)] : []);
    return [
      n.title, n.reference && `Reference: ${n.reference}`, n.issuer && `Issuer: ${n.issuer}`, n.value && `Value: ${rupees(n.value)}`,
      `Closes: ${n.closes ? longTime(n.closes) : 'not known. Look it up before anything else.'}`, `Read from: ${n.seenIn}`, '',
      s.readyForTheBidder ? 'Everything but your own part is here.' : "This docket isn't complete.",
      ...part('Missing', titles('MISSING')), ...part('Runs out before the tender closes', titles('EXPIRES_TOO_SOON')), ...part('Not filled or not checked yet', titles('TO_CHECK')),
      ...part('Yours to fill, sign or price', s.forTheBidder.map(({ item: i }) => i.title + (i.onlyIf ? ` (only if ${i.onlyIf})` : '') + (t.docket.files[i.id] ? ', file added' : ''))),
      '', 'Before you upload', "- Compare this list with the tender's own. The tender's list wins.", '- Look for a corrigendum on the portal.',
      '- Keep every price in the Financial folder. A price in another cover can lose the bid.', "- This app hasn't signed or submitted anything.", '',
    ].filter((l) => l !== null && l !== undefined && l !== false).join('\n');
  }

  // AI and backups

  async setAi(settings, key) {
    if (settings.limit !== undefined && !(Number(settings.limit) >= 0)) throw new Refused('The monthly limit should be a number of dollars.');
    if (key) await this.store.setKey('ai', { key });
    await this.store.change((r) => ({ ...r, ai: { ...r.ai, ...settings } }));
  }
  async forgetAi() { await this.store.dropKey('ai'); await this.store.change((r) => ({ ...r, process: { ...r.process, ai: false } })); }
  async hasKey(id) { return Object.values(await this.store.key(id)).some(Boolean); }

  /** Everything but the keys, in one file. */
  async backup() {
    const files = {};
    for (const name of await this.store.files()) files[`files/${name}`] = await this.store.file(name);
    return { name: `Tender Docket backup ${this.today}.zip`, bytes: zipSync({ 'records.json': strToU8(JSON.stringify(this.records, null, 1)), ...files }) };
  }
  /** Puts a backup in place of what is here. The records it replaces stay among the earlier copies. */
  async restore(bytes) {
    let files, records;
    try { files = unzipSync(bytes); records = readRecords(JSON.parse(strFromU8(files['records.json']))); } catch { throw new Refused("That isn't a backup from this app."); }
    for (const [path, data] of Object.entries(files)) if (path.startsWith('files/') && path.length > 6 && safeName(path.slice(6)) === path.slice(6)) await this.store.storage.put('files', path.slice(6), data);
    await this.store.change(() => records);
  }
}
