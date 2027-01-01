import { keyOf } from '../../shared-libraries/web/docket-kit/index.js';
import { COMPANY } from '../records.js';
import { rupees } from '../assess.js';
import { stepsFor, stepOf } from '../bid.js';
import { REASONS } from '../learn.js';
import { SOURCES } from '../sources.js';
import { MODELS, PROVIDERS, spentThisMonth } from '../ai.js';
import { labelKey } from '../forms.js';
import { saying, longTime, Refused } from '../desk.js';
import { practiceDesk, practiceForm } from '../practice.js';
import { canPickFolder, saveFolder, saveFile, inShell } from '../shell.js';
import { mark } from './marks.js';
import { flow } from './flow.js';

/** Makes an element. Text always goes in as text, never as markup, because tenders are written by strangers. */
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'class') node.className = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false && c !== ''));
  return node;
}
const button = (words, onclick, cls = 'quiet', more = {}) => el('button', { type: 'button', class: cls, onclick, ...more }, words);
const some = (...parts) => parts.filter(Boolean).join('  /  ');
const list = (text) => text.split(',').map((s) => s.trim()).filter(Boolean);
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const day = (iso) => new Date(iso.slice(0, 10) + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const ago = (iso) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const when = (v) => (/^\d{4}-\d\d-\d\dT/.test(v) ? longTime(v) : /^\d{4,}$/.test(v) ? rupees(v) : v);
/** An explanation behind an i, off the surface until somebody asks. */
function tip(words) {
  const box = el('span', { class: 'tipped', hidden: true }, words);
  const b = button('i', () => { box.hidden = !box.hidden; b.setAttribute('aria-expanded', String(!box.hidden)); }, 'tip', { 'aria-label': 'What this means', 'aria-expanded': 'false' });
  return [b, box];
}
const field = (label, input, cls = '') => el('label', { class: `field ${cls}` }, label, input);
const values = (form) => Object.fromEntries(new FormData(form));
const form = (fields, submit, onsubmit, ...more) => el('form', { onsubmit: (e) => { e.preventDefault(); onsubmit(values(e.target)); } }, fields, el('div', { class: 'row wide' }, el('button', { class: 'act' }, submit), more));

let desk, real, tools, state = {}, view = { page: 'tenders' }, busy = false, fresh = null, sayTimer = 0, installer = null;

function say(words, stay) {
  const box = document.getElementById('say');
  box.textContent = words || '';
  clearTimeout(sayTimer);
  if (words && !stay) sayTimer = setTimeout(() => { box.textContent = ''; }, 7000);
}
/** Does one thing at a time and draws what came of it. What went wrong is said, and nothing half-done stays. */
async function act(work, done) {
  if (busy) return false;
  busy = true; document.body.classList.add('busy');
  try { const out = await work(); await refresh(); busy = false; draw(); say(typeof done === 'function' ? done(out) : done); return out ?? true; } catch (e) {
    const words = saying(e);
    if (!words) console.error(e);
    busy = false; await refresh().catch(() => {}); draw(true);
    say(words ?? "That didn't work. What you had is still here.", true);
    return false;
  } finally { busy = false; document.body.classList.remove('busy'); }
}
async function refresh() {
  await desk.store.open();
  state = { keys: {}, earlier: await desk.store.earlier() };
  for (const id of [...SOURCES.map((s) => s.id), 'ai']) state.keys[id] = await desk.hasKey(id);
}
function go(next) { view = next; say(''); draw(); scrollTo(0, 0); document.getElementById('main').focus(); }
const pick = (words, props, onfile, cls = 'file') => {
  const input = el('input', { type: 'file', ...props, onchange: async () => { for (const f of [...input.files]) await onfile(f.name, new Uint8Array(await f.arrayBuffer())); input.value = ''; } });
  return el('label', { class: cls }, words, input);
};
const READS = '.pdf,.docx,.eml,.txt,.html,.htm,.png,.jpg,.jpeg,.webp,image/*';
const withPdf = (work) => async () => { await tools.loadPdf(); return work(); };

// Tenders

function days(t) {
  const left = desk.daysLeft(t);
  if (left === null) return el('div', { class: 'days word soft' }, 'No date');
  if (left < 0) return el('div', { class: 'days word soft' }, 'Closed');
  if (left === 0) return el('div', { class: 'days word strong' }, 'Today');
  return el('div', { class: `days${left <= 3 ? ' strong' : ''}` }, String(left), el('span', {}, left === 1 ? 'day left' : 'days left'));
}
const RESULT = { won: 'Won', lost: 'Lost', cancelled: 'Cancelled', 'not submitted': 'Not submitted' };
/** Where a tender stands, in a few words and a mark. */
function standing(t) {
  const b = t.bid;
  if (!b?.steps) return null;
  if (b.done) return b.decision === 'pass' ? ['none', 'Passed'] : [b.result === 'won' ? 'full' : 'none', RESULT[b.result] ?? 'Closed'];
  if (b.waiting === 'decide') return { bid: ['full', 'Nothing stands against it'], look: ['open', 'Something to find out first'], pass: ['broken', 'Something stands against it'] }[last(t, 'assess').lean];
  if (b.waiting === 'prepare') { const n = desk.status(t).blocking.length; return n ? ['broken', `${many(n, 'thing')} to get ready`] : ['full', 'Everything is there']; }
  return { approve: ['yours', 'Waits for approval'], submit: ['yours', 'Ready for you to submit'], result: ['open', 'Waiting for the result'] }[b.waiting] ?? ['broken', 'Needs a look'];
}
function tenderRow(t, why) {
  const n = t.notice, s = standing(t);
  return el('button', { type: 'button', class: 'tender', onclick: () => openTender(keyOf(n)) }, days(t), el('span', {},
    el('span', { class: 'title' }, n.title),
    el('span', { class: 'soft' }, some(n.issuer, n.place, n.value && rupees(n.value)) || 'No other details'),
    t.changes.length > 0 && !t.bid?.done && el('span', { class: 'strong' }, `Changed: ${[...new Set(t.changes.map((c) => c.what.toLowerCase()))].join(', ')}`),
    t.sample && el('span', { class: 'soft' }, 'A sample from the provider, not a real tender'),
    why && el('span', { class: 'soft' }, why), s && el('span', { class: 'stand' }, mark(s[0], 16), s[1])));
}
async function openTender(key) {
  go({ page: 'tender', key });
  // The app's own first steps need no asking: it reads and assesses, and then waits for the decision.
  if (!desk.find(key).bid?.steps && desk.daysLeft(desk.find(key)) !== null && desk.daysLeft(desk.find(key)) < 0) return;
  if (!desk.find(key).bid?.steps) await act(() => desk.startBid(key));
}

const typed = (n) => [
  field('Title', el('input', { name: 'title', required: true, value: n?.title }), 'wide'), field('Reference', el('input', { name: 'reference', value: n?.reference })), field('Issuer', el('input', { name: 'issuer', value: n?.issuer })),
  field('Place', el('input', { name: 'place', value: n?.place })), field('Value in rupees', el('input', { name: 'value', value: n?.value, placeholder: '12 lakh' })), field('Closes', el('input', { name: 'closes', type: 'datetime-local', value: n?.closes?.slice(0, 16) })),
];
function adding() {
  const close = () => { view.add = null; draw(); };
  if (view.add === 'paste') return form([field("The alert's text", el('textarea', { name: 'text', required: true }), 'wide')], 'Read it', async (v) => { if (await act(() => desk.addText(v.text), (s) => s)) close(); }, button('Cancel', close));
  if (view.add === 'type') return form(typed(), 'Add tender', async (v) => { const k = await act(() => desk.save(null, v)); if (k) openTender(k); }, button('Cancel', close));
  const on = Object.entries(desk.records.sources).filter(([, s]) => s.on).length;
  return el('div', { class: 'row' },
    on ? button('Look for tenders', () => act(() => desk.look(), (out) => out.map((s) => `${s.name}: ${s.say}`).join('. ')), 'act') : button('Connect a tender source', () => go({ page: 'connections' }), 'act'),
    pick('Add a file', { multiple: true, accept: READS }, (name, b) => act(withPdf(() => desk.addFile(name, b)), (s) => s)),
    button('Paste an alert', () => { view.add = 'paste'; draw(); }), button('Type one in', () => { view.add = 'type'; draw(); }));
}
const soonest = (a, b) => (a.notice.closes ?? '9') < (b.notice.closes ?? '9') ? -1 : 1;
function tenders() {
  const all = [...desk.records.tenders].sort(soonest), over = (t) => t.hidden || t.bid?.done || (desk.daysLeft(t) < 0 && desk.daysLeft(t) !== null && t.bid?.decision !== 'bid');
  const under = all.filter((t) => t.bid?.decision === 'bid' && !over(t)), rest = all.filter((t) => !under.includes(t) && !over(t));
  const fits = rest.filter((t) => desk.fit(t).fits), not = rest.filter((t) => !fits.includes(t)), done = all.filter(over);
  const s = desk.suggestions();
  if (!all.length) return welcome();
  return [
    el('h1', {}, fits.length ? `${many(fits.length, 'tender')} to decide on` : under.length ? `${many(under.length, 'bid')} under way` : 'Nothing fits what you bid for yet'), origin(), adding(), beginning(),
    s.length > 0 && el('p', { class: 'nudge' }, button(`${s[0].say}?`, () => go({ page: 'rule' })), el('span', { class: 'soft' }, s.length > 1 ? `and ${many(s.length - 1, 'more suggestion')}, from your own decisions` : 'A suggestion, from your own decisions')),
    fits.length > 0 && el('section', {}, el('h2', {}, 'To decide'), fits.map((t) => tenderRow(t))),
    under.length > 0 && el('section', {}, el('h2', {}, 'Under way'), under.map((t) => tenderRow(t))),
    not.length > 0 && el('section', {}, el('h2', {}, "Doesn't fit", el('small', {}, String(not.length))), not.map((t) => tenderRow(t, desk.fit(t).against.join(' ')))),
    done.length > 0 && el('section', {}, el('h2', {}, 'Finished', el('small', {}, String(done.length))), view.done ? done.reverse().map((t) => tenderRow(t)) : button('Show them', () => { view.done = true; draw(); })),
  ];
}
/** Where the real tenders in the list come from, and how old the list is. */
function origin() {
  const s = desk.records.sources.worldbank;
  if (desk.practice || !s?.on) return null;
  if (s.ok === false) return el('p', { class: 'soft' }, `The daily list of tenders didn't come: ${s.said}`);
  return s.asOf && el('p', { class: 'soft' }, `Real open tenders in India, from the World Bank's open data of ${day(s.asOf)}.`);
}
const beginning = () => !desk.practice && !desk.records.company.name && el('div', { class: 'row' }, button('Say what you bid for', () => go({ page: 'rule' })), button('Fill in your company', () => go({ page: 'company' })), button('Try it with practice tenders', practise));
const welcome = () => [
  el('h1', {}, 'Add your first tender'), adding(),
  el('section', { class: 'first' }, el('h2', {}, 'New here?'), el('div', { class: 'row' }, !desk.practice && button('Try it with practice tenders', practise), button('Fill in your company', () => go({ page: 'company' })), button('Say what you bid for', () => go({ page: 'rule' })))),
];

// One tender

function tender() {
  let t;
  try { t = desk.find(view.key); } catch { return tenders(); }
  const n = t.notice, back = button('‹ Tenders', () => go({ page: 'tenders' }));
  if (view.edit) return [back, el('h1', {}, 'Correct the details'), form(typed(n), 'Save', async (v) => { const k = await act(() => desk.save(view.key, v)); if (k) go({ page: 'tender', key: k }); }, button('Cancel', () => { view.edit = false; draw(); }))];
  if (view.fill) return filling(t);
  return [
    back,
    el('div', { class: 'head' }, days(t), el('div', {}, el('h1', {}, n.title), el('p', {}, some(n.issuer, n.place, n.value && rupees(n.value))),
      n.category && el('p', { class: 'soft' }, n.category),
      el('p', { class: 'soft' }, some(n.closes ? `Closes ${longTime(n.closes)}` : 'No closing date yet. Look it up first.', n.reference, `From ${n.seenIn}`)))),
    t.changes.map((c) => el('p', { class: 'strong' }, `${c.what} changed from ${when(c.before)} to ${when(c.after)}`)),
    t.bid?.steps && strip(t), t.bid?.problem && el('p', { class: 'strong' }, `The process stopped: ${t.bid.problem}`),
    now(t), documents(t),
    el('div', { class: 'row end' }, button('Correct the details', () => { view.edit = true; draw(); }),
      !t.bid?.decision && button(t.hidden ? 'Bring back' : 'Put away', () => act(() => desk.hide(view.key, !t.hidden)))),
    history(t),
  ];
}
/** The process as a line of steps: done, now, still to come. */
function strip(t) {
  const { bid } = t, on = stepsFor(bid.process), at = bid.waiting ?? null, seen = new Set(bid.steps.map((s) => s.step));
  const here = on.findIndex((s) => s.id === at);
  return el('ol', { class: 'strip', 'aria-label': 'Where this bid stands' }, on.map((s, i) => {
    const did = here < 0 ? seen.has(s.id) : i < here && seen.has(s.id), is = s.id === at;
    if (here >= 0 && i < here && !did) return null; // a step this bid didn't need
    if (here < 0 && !did) return null;
    return el('li', { class: is ? 'now' : did ? 'did' : 'next', 'aria-current': is ? 'step' : null }, mark(is ? 'open' : did ? 'full' : 'empty', 15), s.name);
  }));
}
function now(t) {
  const at = t.bid?.waiting;
  if (!t.bid?.steps) return desk.daysLeft(t) < 0 ? el('p', {}, 'This one has closed.') : el('p', { class: 'soft' }, 'Reading…');
  if (at === 'decide') return deciding(t);
  if (at === 'prepare') return preparing(t);
  if (at === 'approve') return approving(t);
  if (at === 'submit') return submitting(t);
  if (at === 'result') return resulting(t);
  return finished(t);
}
const LEAN = { bid: 'Nothing stands against it', look: 'Find these out first', pass: 'Something stands against it' };
const quoted = (l) => l.page && [button(l.by === 'ai' ? `AI, page ${l.page}` : `Page ${l.page}`, (e) => { const q = e.target.nextElementSibling; q.hidden = !q.hidden; }, 'quiet small'), el('q', { hidden: true }, l.by === 'ai' ? l.quote : `… ${l.quote} …`)];
const lines = (all) => ['bad', 'ask', 'good'].flatMap((s) => all.filter((l) => l.state === s).map((l) => el('li', { class: s }, mark({ good: 'full', bad: 'broken', ask: 'open' }[s], 18), el('span', {}, l.say, ' ', quoted(l)))));
const last = (t, step) => t.bid.steps.findLast((s) => s.step === step)?.output;
function deciding(t) {
  const a = last(t, 'assess'), ai = last(t, 'ai');
  return el('section', { class: 'now' }, el('h2', {}, LEAN[a.lean]), el('ul', { class: 'lines' }, lines(a.lines)),
    ai?.note && el('p', { class: 'soft' }, ai.note), ai && !ai.note && el('p', { class: 'soft' }, `AI answered ${ai.facts} of the open questions, for ${ai.cents < 1 ? 'under a cent' : `about $${(ai.cents / 100).toFixed(2)}`}.${ai.dropped ? ` ${many(ai.dropped, 'answer')} had no true quote and ${ai.dropped === 1 ? 'was' : 'were'} dropped.` : ''}`),
    view.passing ? el('div', {}, el('h2', {}, 'Why not?', el('small', {}, 'The app learns from the reason')), el('div', { class: 'chips' }, Object.entries(REASONS).map(([id, words]) => button(words, () => { view.passing = false; act(() => desk.answer(view.key, 'decide', 'pass', { reason: id }), 'Passed'); }, 'chip')), button('Cancel', () => { view.passing = false; draw(); })))
      : el('div', { class: 'row' }, button('Bid for it', () => act(() => desk.answer(view.key, 'decide', 'bid')), 'act'), button('Pass', () => { view.passing = true; draw(); }, 'act plain')));
}

const COVERS = { ELIGIBILITY: 'Eligibility', TECHNICAL: 'Technical', DECLARATIONS: 'Declarations', FINANCIAL: 'Financial' };
const STATES = { READY: ['full', 'Ready'], MISSING: ['broken', 'Missing'], EXPIRES_TOO_SOON: ['half', 'Runs out too soon'], TO_CHECK: ['open', 'To check'], THEIRS: ['yours', 'Yours to do'], NOT_NEEDED: ['none', 'Not needed'] };
function item(t, { item: i, state: s, paper }) {
  const file = t.docket.files[i.id] ?? paper?.file, [shape, words] = s === 'TO_CHECK' && !file ? ['broken', 'To fill'] : STATES[s];
  const off = s === 'NOT_NEEDED', key = view.key, asked = t.asks?.mentions.find((m) => m.id === i.id), own = t.docket.own.includes(i.title);
  return el('div', { class: `item${off ? ' off' : ''}` }, el('div', { class: 'stand' }, mark(shape, 18), words),
    el('div', { class: 'name' }, i.title, file && !off && el('small', {}, file), !file && !off && i.onlyIf && !asked && el('small', {}, `Only if ${i.onlyIf}`), asked && !off && quoted({ ...asked, say: '' })),
    el('div', { class: 'do' },
      !off && i.kind === 'FORM' && file && button(s === 'READY' ? 'Uncheck' : "I've checked it", () => act(() => desk.setChecked(key, i.id, s !== 'READY')), s === 'READY' ? 'quiet' : 'quiet strong'),
      !off && file && button('Open', () => openFile(file), 'quiet', { 'aria-label': `Open the file for ${i.title}` }),
      !off && i.kind !== 'PAPER' && i.cover !== 'FINANCIAL' && !file && pick('Fill a form', { accept: '.docx,.pdf', 'aria-label': `Form to fill for ${i.title}` }, (name, b) => begin(i, name, b)),
      !off && desk.practice && i.id === 'form-1.1' && !file && button('Use the practice form', () => begin(i, 'Annexure II.docx', practiceForm())),
      !off && pick(file ? 'Other file' : 'Add file', { 'aria-label': `File for ${i.title}` }, (name, b) => (i.kind === 'PAPER' ? paperFor(i, name, b) : act(() => desk.attach(key, i.id, name, b), 'File added'))),
      own ? button('Remove', () => act(() => desk.dropOwn(key, i.title)), 'quiet', { 'aria-label': `Remove ${i.title}` }) : button(off ? 'Needed' : 'Not needed', () => act(() => desk.setNeeded(key, i.id, off)), 'quiet', { 'aria-label': `${i.title}: ${off ? 'needed' : 'not needed'}` })));
}
/** A paper added from a docket is kept for every later one too. */
async function paperFor(i, name, b) { view.paper = { kind: i.paper, title: i.title, name, bytes: b }; draw(); document.getElementById('until')?.focus(); }
async function openFile(name) {
  if (tools.preview) return say(PREVIEW.files);
  const bytes = await desk.store.file(name);
  if (!bytes) return say('That file is gone.');
  const type = name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : /\.(png|jpe?g|webp)$/i.test(name) ? `image/${name.split('.').at(-1).toLowerCase().replace('jpg', 'jpeg')}` : null;
  if (type && !inShell) { const url = URL.createObjectURL(new Blob([bytes], { type })); open(url, '_blank', 'noopener'); setTimeout(() => URL.revokeObjectURL(url), 60000); } else await saveFile(name, bytes);
}
const docket = (t) => {
  const s = desk.status(t), extra = (t.asks?.more ?? []).filter((m) => !t.docket.own.includes(m.title) && !desk.records.learned.usual.includes(m.title));
  return [
    view.paper && el('div', { class: 'asking' }, form([field(`Last good day of ${view.paper.name}, if it has one`, el('input', { type: 'date', name: 'until', id: 'until' }))], 'Keep this paper', async (v) => { const p = view.paper; view.paper = null; await act(() => desk.addPaper(p.kind, p.title, p.name, p.bytes, v.until), 'Kept for this docket and later ones'); }, button('Cancel', () => { view.paper = null; draw(); }))),
    Object.entries(COVERS).map(([cover, title]) => el('section', {}, el('h2', {}, title, cover === 'FINANCIAL' && el('small', {}, 'Prices go here and nowhere else')), s.items.filter((x) => x.item.cover === cover).map((x) => item(t, x)))),
    extra.length > 0 && el('section', {}, el('h2', {}, 'Its document also mentions'), extra.map((m) => el('div', { class: 'item two' }, el('div', { class: 'name' }, m.title, quoted(m)), el('div', { class: 'do' }, button('Add to the docket', () => act(() => desk.addOwn(view.key, m.title)), 'quiet', { 'aria-label': `Add ${m.title} to the docket` }))))),
    el('form', { class: 'inline', onsubmit: (e) => { e.preventDefault(); act(() => desk.addOwn(view.key, values(e.target).title)); } }, field('Something else it asks for', el('input', { name: 'title', required: true })), el('button', { class: 'quiet' }, 'Add')),
  ];
};
function preparing(t) {
  const s = desk.status(t), n = s.blocking.length, tried = last(t, 'check');
  return el('section', { class: 'now' }, el('h2', {}, n ? `${many(n, 'thing')} to get ready` : 'Everything is there'),
    tried && !tried.passed && n > 0 && el('p', {}, `Checked, and not ready yet: ${tried.missing.slice(0, 4).join(', ')}${tried.missing.length > 4 ? ` and ${tried.missing.length - 4} more` : ''}.`),
    el('div', { class: 'row' }, button('Check the docket', () => act(() => desk.answer(view.key, 'prepare', 'ready'), (b) => (b.waiting === 'prepare' ? 'Not ready yet' : 'Checked')), n ? 'act plain' : 'act'), saveDocket(t)), docket(t));
}
const PREVIEW = { files: 'Files open and save in the app itself, not in this preview.', keys: 'This preview takes no keys. Only the example provider answers here.' };
const saveDocket = () => [button(canPickFolder ? 'Save the docket folder' : 'Save the docket', () => act(async () => {
  if (tools.preview) return PREVIEW.files;
  if (canPickFolder) { const f = await desk.docketFolder(view.key); return (await saveFolder(f.name, f.files, f.covers)) ? `Saved ${f.name}` : 'Not saved'; }
  const z = await desk.docketZip(view.key); return (await saveFile(z.name, z.bytes, 'application/zip')) ? `Saved ${z.name}` : 'Not saved';
}, (s) => s))];
function approving() {
  return el('section', { class: 'now' }, el('h2', {}, 'A second person looks at it'), el('div', { class: 'row' }, saveDocket()),
    el('form', { onsubmit: (e) => { e.preventDefault(); act(() => desk.answer(view.key, 'approve', e.submitter.value, values(e.target))); } }, field('Who looked', el('input', { name: 'name', required: true })), el('div', { class: 'row wide' }, el('button', { class: 'act', value: 'yes' }, 'Approve'), el('button', { class: 'act plain', value: 'no' }, 'Send back'))));
}
function submitting(t) {
  const s = desk.status(t);
  return el('section', { class: 'now' }, el('h2', {}, 'Your part'), el('ol', { class: 'yours' }, ['Save the docket and open it.', 'Compare it with the tender’s own list, and look for a corrigendum on the portal.', 'Fill the prices in the portal’s own price sheet.', 'Make the declarations, sign, and submit on the portal.'].map((x) => el('li', {}, x))),
    el('p', { class: 'soft' }, `Only you can do these: ${s.forTheBidder.map((x) => x.item.title.split(':')[0]).join(', ')}.`),
    el('div', { class: 'row' }, saveDocket(), button('I submitted it', () => act(() => desk.answer(view.key, 'submit', 'yes'), 'Good luck'), 'act'), button("We didn't submit", () => act(() => desk.answer(view.key, 'submit', 'no'))), button('Change something', () => act(() => desk.undo(view.key, 'prepare')))));
}
function resulting() {
  return el('section', { class: 'now' }, el('h2', {}, 'Submitted. Who won?'), el('form', { onsubmit: (e) => { e.preventDefault(); act(() => desk.answer(view.key, 'result', e.submitter.value, values(e.target)), (b) => (b.result === 'won' ? 'Well done' : 'Kept')); } },
    field('Winning price, if you know it', el('input', { name: 'winning', placeholder: '11.8 lakh' })), field('Anything to remember', el('input', { name: 'note' })),
    el('div', { class: 'row wide' }, el('button', { class: 'act', value: 'won' }, 'We won'), el('button', { class: 'act plain', value: 'lost' }, 'We lost'), el('button', { class: 'act plain', value: 'cancelled' }, 'It was cancelled'))));
}
function finished(t) {
  const b = t.bid, passed = b.decision === 'pass', found = desk.suggestions();
  return el('section', { class: 'now' }, el('h2', {}, passed ? `Passed: ${REASONS[b.reason]?.toLowerCase() ?? 'no reason given'}` : RESULT[b.result] ?? 'Closed'),
    b.winning && el('p', {}, `The winning price was ${rupees(b.winning)}.`), b.note && el('p', {}, b.note),
    el('div', { class: 'row' }, found.length > 0 && button(found.length === 1 ? 'See what it suggests' : `See its ${found.length} suggestions`, () => go({ page: 'rule' }), 'act'), button(passed ? 'Decide again' : 'Correct the result', () => act(() => desk.undo(view.key, passed ? 'decide' : b.result === 'not submitted' ? 'submit' : 'result')))));
}
function documents(t) {
  const { link, seenIn } = t.notice;
  return el('section', {}, el('h2', {}, 'Tender document'),
    seenIn === 'World Bank' && el('p', { class: 'soft' }, "This notice is from the World Bank's open data, under CC BY 4.0. Its page says the closing hour and where to get the papers. Copy the notice's words and paste them here, and the app reads its conditions."),
    (t.docs ?? []).map((d) => el('div', { class: 'item two' }, el('div', { class: 'name' }, d.file, el('small', {}, `${many(d.pages, 'page')} read${d.scanned ? ', some from a scan' : ''}`)), el('div', { class: 'do' }, button('Open', () => openFile(d.file), 'quiet', { 'aria-label': `Open ${d.file}` })))),
    view.words && form([field("The notice's or the document's words", el('textarea', { name: 'text', required: true }), 'wide')], 'Read it', async (v) => { view.words = false; await act(() => desk.addDocument(view.key, 'Pasted notice.txt', new TextEncoder().encode(v.text)), 'Read'); }, button('Cancel', () => { view.words = false; draw(); })),
    !view.words && el('div', { class: 'row' }, link && el('a', { class: 'quiet', href: link, target: '_blank', rel: 'noopener noreferrer' }, 'Open its notice'), button('Paste its words', () => { view.words = true; draw(); }), pick(t.docs?.length ? 'Add another' : 'Add it, and the app reads its conditions', { accept: READS }, (name, b) => act(withPdf(() => desk.addDocument(view.key, name, b)), 'Read'))));
}
const SAID = { bid: 'to bid', pass: 'to pass', ready: 'ready', yes: 'yes', no: 'no', won: 'won', lost: 'lost', cancelled: 'cancelled' };
const HANDED = { yes: 'submitted', no: 'not submitted' };
function what(s) {
  const o = s.output;
  return { read: () => (o.documents ? `${many(o.found, 'condition')} found, ${o.open} open` : 'No document yet'), ai: () => o.note ?? `${many(o.facts, 'answer')} from ${o.model}`, assess: () => LEAN[o.lean], check: () => (o.passed ? 'Everything is there' : `${o.missing.length} missing`), pack: () => many(o.files.length, 'file'), submit: () => HANDED[o.answer], learn: () => (o.suggestions.length ? many(o.suggestions.length, 'suggestion') : 'Nothing new') }[s.step]?.() ?? SAID[o.answer] ?? '';
}
function history(t) {
  if (!t.bid?.steps?.length) return null;
  const all = [...(t.bid.undone ?? []).flatMap((u) => u.steps.map((s) => ({ ...s, undone: u.why }))), ...t.bid.steps].sort((a, b) => (a.at < b.at ? -1 : 1));
  return el('details', {}, el('summary', {}, 'What happened'), el('ul', { class: 'log' }, all.map((s) => el('li', { class: s.undone ? 'off' : '' }, el('time', {}, ago(s.at)), el('span', {}, `${stepOf(s.step).name}: ${what(s).replace(/^./, (c) => c.toLowerCase())}`, s.undone && el('small', {}, `Undone. ${s.undone}.`)), el('span', { class: 'soft' }, { app: 'the app', ai: 'AI', you: 'you' }[s.by] ?? s.by)))));
}

// Filling a tender's own form

async function begin(i, name, bytes) {
  const open = await act(withPdf(() => desk.openForm(name, bytes)));
  if (open) go({ page: 'tender', key: view.key, fill: { item: i, open, answers: Object.fromEntries(open.plan.map((b) => [b.id, b.value])), taught: {} } });
}
function filling(t) {
  const { item: i, open, answers, taught } = view.fill, back = () => go({ page: 'tender', key: view.key });
  const mine = open.plan.filter((b) => !b.theirs), theirs = open.plan.filter((b) => b.theirs), known = mine.filter((b) => b.value).length;
  const choose = (b, input) => el('select', { 'aria-label': `What ${b.label} is`, onchange: (e) => { const f = e.target.value; if (f) { taught[b.id] = f; input.value = answers[b.id] = desk.records.company[f] ? fillText(f) : ''; } else delete taught[b.id]; } },
    el('option', { value: '' }, 'Only for this form'), COMPANY.fields.map((f) => el('option', { value: f.id, selected: taught[b.id] === f.id }, `This is our ${f.label.toLowerCase().replace(/^(pan|gstin|epf|esi|pin)/, (x) => x.toUpperCase())}`)));
  return [button('‹ Back to the docket', back), el('h1', {}, open.name), el('p', {}, `${known} of ${many(mine.length, 'blank')} filled from your company file. ${known < mine.length ? 'Tell the app what the others are, and it knows them next time.' : ''}`),
    grouped(mine, (b) => { const input = el('input', { value: answers[b.id], 'aria-label': b.label, oninput: (e) => { answers[b.id] = e.target.value; } }); return el('div', { class: 'blank' }, el('span', {}, mark(b.value ? 'full' : 'open', 16), b.label), input, !b.field ? choose(b, input) : el('span', { class: 'soft' }, b.value ? (b.learned ? 'You taught it this' : '') : 'Not in your company file')); }),
    theirs.length > 12 ? el('p', { class: 'soft' }, `${theirs.length} more are left blank for you: prices, signatures, dates and declarations.`) : theirs.length > 0 && [el('h2', {}, 'Left blank for you'), el('ul', { class: 'lines' }, theirs.map((b) => el('li', {}, mark('yours', 18), el('span', {}, b.label))))],
    el('div', { class: 'row' }, button('Fill the form', async () => { const left = await act(() => desk.fillForm(view.key, i.id, open, answers, taught), (l) => (l.length ? `Filled, except: ${l.join(' ')}` : 'Filled. Open it, check it, then say so.')); if (left) { const words = document.getElementById('say').textContent; go({ page: 'tender', key: view.key }); say(words, left.length > 0); } }, 'act'), button('Cancel', back))];
}
/** A short form is one list. A whole tender document is a list for each form in it, open where the app knows an answer. */
function grouped(blanks, row) {
  if (blanks.length <= 40) return el('div', { class: 'blanks' }, blanks.map(row));
  const groups = [];
  for (const b of blanks) { if (!groups.length || groups.at(-1).name !== b.under) groups.push({ name: b.under, all: [] }); groups.at(-1).all.push(b); }
  const known = (g) => g.all.filter((b) => b.value).length;
  return groups.map((g) => el('details', { class: 'group', open: known(g) > 0 }, el('summary', {}, g.name ?? 'Before the first heading', el('small', {}, known(g) ? `${known(g)} of ${g.all.length} filled` : String(g.all.length))), el('div', { class: 'blanks' }, g.all.map(row))));
}
const fillText = (id) => { const v = desk.records.company[id], f = COMPANY.fields.find((x) => x.id === id); return f.type === 'MONEY' ? rupees(v).replace('₹', 'Rs. ') : f.type === 'DATE' ? longTime(`${v}T00:00`) : v; };

// Company

function company() {
  const file = desk.company(), groups = [...new Set(COMPANY.fields.map((f) => f.group))], missing = file.missing;
  const value = (f) => file.answers[f.id]?.value ?? '';
  const input = (f) => (f.type === 'CHOICE' ? el('select', { name: f.id }, el('option', { value: '' }, ''), f.choices.map((c) => el('option', { value: c, selected: c === value(f) }, c)))
    : el('input', { name: f.id, value: f.type === 'MONEY' && value(f) ? rupees(value(f)) : value(f), type: f.type === 'DATE' ? 'date' : f.type === 'EMAIL' ? 'email' : 'text', placeholder: f.type === 'MONEY' ? '40 lakh' : null }));
  const kinds = desk.kinds, kind = el('select', {}, kinds.map((k) => el('option', { value: k.paper }, k.title))), until = el('input', { type: 'date' });
  return [el('h1', {}, missing.length ? 'Your company' : 'Your company is ready for any docket'), missing.length > 0 && el('p', { class: 'soft' }, `Still needed: ${missing.map((f) => f.label).join(', ')}`),
    form(groups.map((g) => [el('h2', { class: 'wide' }, g), COMPANY.fields.filter((f) => f.group === g).map((f) => field(f.label, input(f)))]), 'Save', (v) => act(() => desk.saveCompany(v), 'Saved')),
    el('h2', {}, 'Papers'), desk.records.papers.map((p) => { const gone = p.validUntil && p.validUntil < desk.today; return el('div', { class: 'item' }, el('div', { class: 'stand' }, mark(gone ? 'half' : 'full', 18), gone ? 'Expired' : p.validUntil ? `Until ${day(p.validUntil)}` : 'No expiry'), el('div', { class: 'name' }, p.title, el('small', {}, p.file)), el('div', { class: 'do' }, button('Open', () => openFile(p.file), 'quiet', { 'aria-label': `Open ${p.title}` }), button('Remove', () => act(() => desk.dropPaper(p.file)), 'quiet', { 'aria-label': `Remove ${p.title}` }))); }),
    el('div', { class: 'grid' }, field('Kind of paper', kind), field('Last good day, if it has one', until), el('div', { class: 'row wide' }, pick("Add this paper's file", {}, (name, b) => act(() => desk.addPaper(kind.value, kind.selectedOptions[0].textContent, name, b, until.value), 'Paper added'))))];
}

// What they bid for, and what the app has learned

function rule() {
  const r = desk.records.rule, s = desk.suggestions(), { accepted, labels, usual } = desk.records.learned, taught = Object.entries(labels);
  const words = (label, name, hint) => field(label, el('input', { name, value: r[name].join(', '), placeholder: hint }), 'wide');
  const sum = (v) => (v ? rupees(v) : '');
  return [el('h1', {}, 'What you bid for'),
    s.length > 0 && el('section', { class: 'suggest' }, el('h2', {}, 'Suggested from your decisions', tip('The app counts what you decided, why, and how it ended. It never changes a rule by itself, and you can take back any change.')), s.map((x) => el('div', { class: 'offer' }, el('p', { class: 'title' }, x.say), el('p', { class: 'soft' }, x.why, x.now !== x.then ? ` Tenders to decide on would go from ${x.now} to ${x.then}.` : ''), el('div', { class: 'row' }, button('Do that', () => act(() => desk.accept(x.id), 'Changed'), 'act'), button('No', () => act(() => desk.decline(x.id), "It won't ask again"), 'act plain'))))),
    form([words('Any of these words', 'anyOf', 'street lighting, electrical'), words('None of these words', 'noneOf', 'supply'), words('Places', 'places', 'Hyderabad, Warangal'),
      field('Lowest value', el('input', { name: 'from', value: sum(r.from), placeholder: '5 lakh' })), field('Highest value', el('input', { name: 'upTo', value: sum(r.upTo), placeholder: '2 crore' })), field('Fewest days left', el('input', { name: 'minDaysLeft', type: 'number', min: 0, max: 365, value: r.minDaysLeft }))],
    'Save', async (v) => { if (await act(() => desk.setRule({ ...v, anyOf: list(v.anyOf), noneOf: list(v.noneOf), places: list(v.places) }))) go({ page: 'tenders' }); }, tip('Put a comma between words. Leave a line empty to allow anything.')),
    (accepted.length > 0 || taught.length > 0 || usual.length > 0) && el('section', {}, el('h2', {}, 'What it has learned'),
      accepted.map((a, i) => el('div', { class: 'item two' }, el('div', { class: 'name' }, a.say, el('small', {}, day(a.at))), el('div', { class: 'do' }, i === accepted.length - 1 && button('Take it back', () => act(() => desk.takeBack(), 'Taken back'))))),
      taught.map(([label, id]) => el('div', { class: 'item two' }, el('div', { class: 'name' }, `“${label}” on a form`, el('small', {}, `is your ${COMPANY.fields.find((f) => f.id === id).label.toLowerCase()}`)), el('div', { class: 'do' }, button('Forget', () => act(() => desk.forgetLabel(label)), 'quiet', { 'aria-label': `Forget ${label}` })))))];
}

// The process

function process() {
  const p = desk.records.process, done = desk.records.tenders.filter((t) => t.bid?.done), won = done.filter((t) => t.bid.result === 'won').length, lost = done.filter((t) => t.bid.result === 'lost').length;
  const at = {};
  for (const t of desk.records.tenders) if (t.bid?.waiting) at[t.bid.waiting] = (at[t.bid.waiting] ?? 0) + 1;
  const toggle = (id, words, more) => el('label', { class: 'switch' }, el('input', { type: 'checkbox', role: 'switch', checked: p[id], onchange: (e) => act(() => desk.setProcess(id, e.target.checked)) }), el('span', {}, words, el('small', {}, more)));
  return [el('h1', {}, 'How a bid runs'), el('p', { class: 'soft' }, won + lost ? `${won} won of ${many(won + lost, 'finished bid')}` : 'No finished bids yet'),
    el('div', { class: 'flow' }, flow(p, at)),
    el('h2', {}, 'Change it'), toggle('approver', 'A second person approves', 'Before a docket is handed over'), toggle('ai', 'Ask AI what the reading left open', state.keys.ai ? 'With your key and your monthly limit' : 'Needs your own key, under Connections'),
    el('p', { class: 'soft' }, 'Bids that have started keep the process they started with.'),
    el('div', { class: 'row' }, button('Save it as BPMN', () => act(() => tools.preview ? Promise.reject(new Refused(PREVIEW.files)) : saveFile('Tender bid.bpmn', new TextEncoder().encode(desk.bpmn()), 'application/xml'), 'Saved'), 'act plain', {}), tip('BPMN is the usual file for business processes. Camunda, bpmn.io and Visio can open it.'))];
}

// Connections

function source(s) {
  const mine = desk.records.sources[s.id], has = state.keys[s.id], open = view.source === s.id;
  const inputs = s.asks.map((a) => field(a.label + (a.optional ? ', if you have one' : ''), el('input', { name: a.id, type: a.secret ? 'password' : 'text', autocomplete: 'off', spellcheck: 'false', value: a.secret ? '' : mine?.set?.[a.id] ?? '', placeholder: a.secret && has ? 'Saved. Type to replace it' : a.hint ?? '' }), a.id === 'url' ? 'wide' : ''));
  const save = async (v) => { const set = {}, key = {}; for (const a of s.asks) (a.secret ? key : set)[a.id] = (v[a.id] ?? '').trim(); if (await act(() => desk.setSource(s.id, true, set, key))) { view.source = null; await act(() => desk.look(s.id), (o) => `${o[0].name}: ${o[0].say}`); } };
  return el('div', { class: 'source' }, el('div', { class: 'item' }, el('div', { class: 'stand' }, mark(mine?.on ? (mine.ok === false ? 'broken' : 'full') : 'empty', 18), mine?.on ? (mine.ok === false ? 'Needs a look' : 'On') : 'Off'),
    el('div', { class: 'name' }, el('span', { class: 'title' }, s.name), el('small', {}, s.about, s.shell && !inShell && ' It answers only the installed app for Windows, Mac, Linux or Android.'), s.daily && el('small', {}, s.checked), mine?.said && el('small', { class: mine.ok === false ? 'strong' : '' }, `${ago(mine.tried)}: ${mine.said}`)),
    el('div', { class: 'do' }, mine?.on && button('Look now', () => act(() => desk.look(s.id), (o) => `${o[0].name}: ${o[0].say}`)), (s.asks.length > 0 || !mine?.on) && button(mine?.on ? 'Change' : 'Connect', () => (tools.preview ? say(PREVIEW.keys) : s.asks.length ? (view.source = open ? null : s.id, draw()) : save({}))), mine && button(mine.on ? 'Turn off' : 'Forget it', () => act(() => (mine.on ? desk.setSource(s.id, false) : desk.forgetSource(s.id)), mine.on ? 'Off' : 'Its key is gone too')))),
  open && form([inputs, el('p', { class: 'soft wide' }, s.checked, s.site && [' ', el('a', { href: s.site, target: '_blank', rel: 'noopener noreferrer' }, 'Their page')])], mine?.on ? 'Save and look' : 'Connect and look', save, button('Cancel', () => { view.source = null; draw(); })));
}
function aiPart() {
  const ai = desk.records.ai, on = desk.records.process.ai, provider = PROVIDERS.find((p) => p.id === (view.provider ?? ai.provider));
  return el('section', {}, el('h2', {}, 'AI', el('small', {}, 'Optional'), tip('The app reads tenders by itself. AI is asked only what that reading left open, sees only the pages that could answer, and every answer has to quote its page. The key and the bill are yours.')),
    el('div', { class: 'item' }, el('div', { class: 'stand' }, mark(on && state.keys.ai ? 'full' : on ? 'broken' : 'empty', 18), on ? (state.keys.ai ? 'On' : 'Needs a key') : 'Off'), el('div', { class: 'name' }, PROVIDERS.find((p) => p.id === ai.provider).name, el('small', {}, `About $${(spentThisMonth(ai, desk.today) / 100).toFixed(2)} of $${ai.limit || 0} this month`)),
      el('div', { class: 'do' }, button('Set up', () => { if (tools.preview) return say(PREVIEW.keys); view.ai = !view.ai; draw(); }), on && button('Turn off', () => act(() => desk.setProcess('ai', false))), state.keys.ai && button('Forget the key', () => act(() => desk.forgetAi(), 'The key is gone'))))
    , view.ai && form([
      field('Who runs it', el('select', { onchange: (e) => { view.provider = e.target.value; draw(); } }, PROVIDERS.map((p) => el('option', { value: p.id, selected: p.id === provider.id }, p.name))), 'wide'),
      provider.asks.map((a) => field(a.label, el('input', { name: a.id, type: a.secret ? 'password' : 'text', autocomplete: 'off', value: a.secret ? '' : ai[a.id] ?? '', placeholder: a.secret && state.keys.ai ? 'Saved. Type to replace it' : a.hint ?? '' }))),
      field('Model', el('select', { name: 'model' }, MODELS.map((m) => el('option', { value: m.id, selected: m.id === (ai.model || MODELS[0].id) }, `${m.name}, $${m.in} in and $${m.out} out for a million tokens`)))), field('Most to spend in a month, in dollars', el('input', { name: 'limit', type: 'number', min: 0, step: 'any', value: ai.limit })),
      el('p', { class: 'soft wide' }, 'Claude Opus 5.6 needs an account whose requests Anthropic may keep for 30 days. Where a model declines a question, another Claude model may answer it.'),
      provider.shell && !inShell && el('p', { class: 'soft wide' }, 'This one may only work in the desktop or Android app, not in a browser.'),
    ], 'Save and switch on', async (v) => { const { key, ...set } = v; if (await act(async () => { await desk.setAi({ ...set, provider: provider.id }, key.trim()); await desk.setProcess('ai', true); }, 'AI is on for bids that start from now')) { view.ai = false; view.provider = null; draw(); } }));
}
function connections() {
  const saved = localStorageGet('scan languages') || 'eng';
  return [el('h1', {}, 'Connections'),
    el('section', {}, el('h2', {}, 'Tender sources', tip('Your account and your key with the provider. They stay on this device and go only to that provider. No backup or docket holds them.')), SOURCES.filter((s) => !s.practice || desk.practice).map(source)),
    aiPart(),
    tools.scan && el('section', {}, el('h2', {}, 'Scans', tip('Read on this device. The files for a language load the first time you use it.')), el('div', { class: 'grid' }, field('Languages to look for', el('select', { onchange: (e) => { localStorage.setItem('scan languages', e.target.value); say('Kept'); } }, [['eng', 'English'], ['eng+hin', 'English and Hindi'], ['eng+tel', 'English and Telugu'], ['eng+hin+tel', 'English, Hindi and Telugu']].map(([v, w]) => el('option', { value: v, selected: v === saved }, w)))))),
    !desk.practice && el('section', {}, el('h2', {}, 'Your records', tip('Everything is on this device alone. A browser can clear what a site keeps, so save a backup now and then. It holds everything but your keys.')),
      el('div', { class: 'row' }, button('Save a backup', () => act(async () => { const b = await desk.backup(); return saveFile(b.name, b.bytes, 'application/zip'); }, 'Backup saved'), 'act plain'), pick('Put a backup back', { accept: '.zip' }, (_, b) => act(() => desk.restore(b), 'Your records are back')), button(`Earlier copies (${state.earlier.length})`, () => { view.earlier = !view.earlier; draw(); })),
      view.earlier && el('ul', { class: 'log' }, state.earlier.slice(0, 20).map((k) => el('li', {}, el('time', {}, ago(k.slice(0, 24))), el('span', {}), button('Go back to this', () => act(() => desk.store.goBack(k), 'Back as it was')))))),
    el('section', {}, el('h2', {}, 'This app'), el('p', { class: 'soft' }, some(inShell ? 'The installed app' : matchMedia('(display-mode: standalone)').matches ? 'Installed from the browser' : 'In a browser', `Version ${__VERSION__} (${__BUILD__})`)),
      el('div', { class: 'row' }, installer && button('Install it on this device', async () => { installer.prompt(); installer = null; draw(); }, 'act plain'), !desk.practice && button('Try it with practice tenders', practise)))];
}
const localStorageGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

// Telling us what went wrong. Nothing is sent by itself, and nothing of the company or its tenders goes in.

function report() {
  const on = Object.entries(desk.records.sources).filter(([, s]) => s.on).map(([id, s]) => `${id}${s.ok === false ? ' (not answering)' : ''}`).join(', ') || 'none';
  const about = [`Version ${__VERSION__} (${__BUILD__})${inShell ? ', installed app' : matchMedia('(display-mode: standalone)').matches ? ', installed from the browser' : ', browser'}${desk.practice ? ', practice' : ''}`, `On: ${navigator.userAgent}`, `Screen: ${innerWidth} by ${innerHeight}`, `Sources: ${on}`].join('\n');
  const box = el('textarea', { id: 'what', required: true }), text = () => `${box.value.trim()}\n\n${about}`;
  return [el('h1', {}, 'Report a problem'), field('What did you do, what happened, and what did you expect?', box), el('p', { class: 'soft', style: 'margin-top:1.5rem' }, 'These details go with it:'), el('pre', {}, about),
    el('p', {}, 'Leave out company and tender details. A report on GitHub is public.'),
    el('div', { class: 'row' }, button('Copy the report', async () => { try { await navigator.clipboard.writeText(text()); say('Copied. Paste it in a message to whoever gave you this app.'); } catch { say("Copying isn't allowed here. Select the words and copy them yourself."); } }, 'act'),
      button('Open it on GitHub', () => { const url = `https://github.com/mbaliga/tender-apply/issues/new?${new URLSearchParams({ title: 'Beta: ' + (box.value.trim().split('\n')[0].slice(0, 70) || 'a problem'), body: text() })}`; el('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }).click(); }, 'act plain'))];
}

async function practise() {
  say('Setting out the practice tenders', true);
  await tools.loadPdf();
  const next = await practiceDesk({ ...tools });
  desk = next; await refresh(); go({ page: 'tenders' });
}
const PAGES = { tenders: ['Tenders', tenders], tender: [null, tender], rule: ['What you bid for', rule], company: ['Company', company], process: ['Process', process], connections: ['Connections', connections], report: [null, report] };

/** What was typed and not saved yet, so that something else changing on the page doesn't lose it. */
function unsaved() {
  const kept = [];
  for (const box of document.querySelectorAll('main form [name]:not([type=password])')) { const before = box.tagName === 'SELECT' ? [...box.options].find((o) => o.defaultSelected)?.value ?? box.options[0]?.value ?? '' : box.defaultValue; if (box.type !== 'checkbox' && box.value !== before) kept.push([box.name, box.value]); }
  return kept;
}
let drawn = null;
function draw(keep = drawn === view.page) {
  const typed_ = keep && drawn === view.page ? unsaved() : [], nav = document.getElementById('nav'), main = document.getElementById('main');
  drawn = view.page;
  nav.replaceChildren(...Object.entries(PAGES).filter(([, [words]]) => words).map(([page, [words]]) => button(words, () => go({ page }), '', { 'aria-current': page === view.page || (page === 'tenders' && view.page === 'tender') ? 'page' : null })));
  const banner = [
    desk.practice && el('div', { class: 'banner' }, el('span', {}, 'Practice. Everything here is made up.'), real ? button('Leave practice', async () => { desk = real; await refresh(); go({ page: 'tenders' }); }) : button('Start again', practise)),
    fresh && el('div', { class: 'banner' }, el('span', {}, 'A new version is ready.'), button('Use it', () => { navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); fresh.postMessage('take over'); })),
  ];
  const foot = view.page !== 'report' && el('footer', {}, el('span', { class: 'soft' }, 'Beta'), button('Report a problem', () => go({ page: 'report' })));
  main.replaceChildren(...[...banner, ...PAGES[view.page][1](), foot].flat(9).filter(Boolean));
  for (const [name, value] of typed_) { const box = main.querySelector(`form [name="${CSS.escape(name)}"]`); if (box && !(view.page === 'company' && keep === 'saved')) box.value = value; }
}

/** Gets the day's real tenders without being asked. It never gets in the way: what goes wrong shows in the list and under Connections. */
async function daily() {
  if (desk.practice || (inShell && !desk.records.sources.worldbank?.on)) return;
  const mine = desk;
  try { const out = await mine.daily(); if (out.length && desk === mine && !busy && !view.fill && !document.querySelector('main textarea')) { await refresh(); draw(); } } catch (e) { console.error(e); }
}

export async function start({ open, tools: given }) {
  tools = given;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installer = e; if (view.page === 'connections') draw(); });
  addEventListener('fresh version', (e) => { fresh = e.detail; if (desk) draw(); });
  try {
    if (open) { real = desk = await open(); navigator.storage?.persist?.(); await refresh(); draw(); daily(); } else await practise();
  } catch (e) {
    console.error(e);
    document.getElementById('main').replaceChildren(el('h1', {}, "Your records can't be opened"), el('p', {}, e.message));
  }
  // Another window of the app may have changed the records.
  document.addEventListener('visibilitychange', async () => { if (!document.hidden && desk && !desk.practice && !busy && !view.fill) { await refresh(); draw(); daily(); } });
  return { say };
}
