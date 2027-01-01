// Fills a tender's own form, a Word file or a PDF, with the company's saved details. The form keeps its own look: only
// its blanks change. What the app doesn't know it asks, and it remembers the answer for the next form that words it so.
// Prices, dates of signing, declarations and signatures are found, listed as the bidder's, and left blank.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { PDFDocument, StandardFonts, PDFTextField, PDFDropdown, PDFCheckBox, PDFSignature, PDFName } from 'pdf-lib';
import { COMPANY } from './records.js';
import { pdfPages, kindOf, Unreadable } from './read.js';
import { rupees } from './assess.js';

const BLANK = /_{3,}|\.{5,}|…{2,}|(?:_ ){3,}_?|(?:\. ){4,}\.?/g;
const HEAD = /^(?:form|annex(?:ure)?|appendix|schedule|section|letter of|part|proforma|format)\b/i;
const letters = (s) => /\p{L}{2,}/u.test(s);

/** A label as it is compared: no numbering, no brackets, no punctuation. */
export const labelKey = (label) => label.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/^\s*(?:\(?[\divxa-z]{1,4}[.)]\s*)+/i, '').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
const KNOWN = new Map(COMPANY.fields.flatMap((f) => [f.label, ...f.alsoCalled].map((l) => [labelKey(l), f.id])));
const THEIRS = /\b(sign\w*|seal|stamp|initials?|declar\w*|certif(?:y|ied)|undertak\w*|affirm\w*|witness\w*|prices?|rates?|quoted?|amount|total|cost|in words|in figures|percent\w*|discount)\b|^(date|dated|place)$/i;

/** What a form's blank is about: `{ field }` when a company detail answers it, `{ theirs: true }`, or `{}` for the person to say. */
export function about(label, learned = {}) {
  const key = labelKey(label);
  const field = KNOWN.get(key) ?? learned[key];
  if (field) return { field, learned: !KNOWN.has(key) };
  return THEIRS.test(key) ? { theirs: true } : {};
}

const long = (iso) => new Date(iso + 'T00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** A saved answer as a form would have it. */
export function written(id, value) {
  const type = COMPANY.fields.find((f) => f.id === id)?.type;
  return type === 'DATE' ? long(value) : type === 'MONEY' ? rupees(value).replace('₹', 'Rs. ') : value;
}

// Word

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unescape = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[n]));

/** The paragraphs, and the tables' rows of cells, with where each stands in the file. The rest of the file is never touched. */
function outline(xml) {
  const paragraphs = [], rows = [], stack = [];
  const nearest = (tag) => stack.findLast((s) => s.tag === tag);
  for (const m of xml.matchAll(/<(\/?)w:(p|t|tc|tr)(?=[\s>/])[^>]*?(\/?)>/g)) {
    const [whole, closing, tag, self] = m, at = m.index, end = at + whole.length;
    if (!closing && !self) {
      const one = { tag, start: at, inner: end, texts: [], cells: [], paragraphs: [] };
      if (tag === 'p') { paragraphs.push(one); one.cell = nearest('tc'); one.cell?.paragraphs.push(one); }
      if (tag === 'tc') nearest('tr')?.cells.push(one);
      if (tag === 'tr') rows.push(one);
      stack.push(one);
    } else if (!closing) { if (tag === 'p') { const one = { tag, start: at, end, empty: true, texts: [], cell: nearest('tc') }; one.cell?.paragraphs.push(one); } } else {
      let i = stack.length - 1;
      while (i >= 0 && stack[i].tag !== tag) i--;
      if (i < 0) continue;
      const [one] = stack.splice(i);
      one.close = at; one.end = end;
      if (tag === 't') nearest('p')?.texts.push({ start: one.start, end, text: unescape(xml.slice(one.inner, at)) });
    }
  }
  const text = (p) => p.texts.map((t) => t.text).join('');
  return { paragraphs, rows, text };
}

function docxForm(bytes) {
  let files, xml;
  try { files = unzipSync(bytes); xml = strFromU8(files['word/document.xml']); } catch { throw new Unreadable("It can't be opened as a Word file."); }
  const { paragraphs, rows, text } = outline(xml);
  const blanks = [];
  const add = (label, how) => blanks.push({ id: `b${blanks.length + 1}`, label: label.replace(/\s+/g, ' ').trim().slice(-160), how });
  const said = (cell) => cell.paragraphs.map(text).join(' ').trim();
  for (const p of paragraphs) {
    let from = 0;
    const whole = text(p);
    for (const m of whole.matchAll(BLANK)) {
      let label = whole.slice(from, m.index).replace(/[\s:\-–]+$/, '');
      if (!letters(label) && p.cell) { // the label is in the cell before
        const row = rows.find((r) => r.cells.includes(p.cell));
        label = row ? row.cells.slice(0, row.cells.indexOf(p.cell)).map(said).findLast(letters) ?? '' : '';
      }
      from = m.index + m[0].length;
      if (letters(label)) add(label, { p, from: m.index, to: from });
    }
  }
  for (const row of rows) {
    // One label and one empty cell is a question. A row with several empty cells is a grid, which is the person's to fill.
    const empty = row.cells.filter((c) => !said(c) && c.paragraphs.length && !/<w:(drawing|pict|sdt|object)\b/.test(xml.slice(c.start, c.end)));
    if (empty.length !== 1) continue;
    const label = row.cells.slice(0, row.cells.indexOf(empty[0])).map(said).findLast(letters);
    if (label) add(label, { cell: empty[0] });
  }
  // Some forms, the World Bank's among them, put a question in a box of its own and leave room for the answer under it.
  for (const row of rows) {
    const [cell] = row.cells, label = row.cells.length === 1 ? said(cell) : '';
    if (label && label.length < 90 && !label.match(BLANK) && KNOWN.has(labelKey(label)) && OURS.test(labelKey(label))) add(label, { cell, under: true });
  }
  const order = (b) => (b.how.p ?? b.how.cell).start;
  blanks.sort((a, b) => order(a) - order(b));
  // A whole tender document holds many forms. Each blank is listed under the heading that stands before it.
  const heads = paragraphs.filter((p) => !p.cell && !p.empty).flatMap((p) => {
    const said = text(p).replace(/\s+/g, ' ').trim();
    return said.length > 3 && said.length < 120 && !/\t\d+$/.test(text(p)) && !said.match(BLANK) && (HEAD.test(said) || /<w:pStyle w:val="[^"]*(?:head|title|ubtitle)[^"]*"/i.test(xml.slice(p.start, p.inner + 400))) ? [{ start: p.start, said }] : [];
  });
  for (const b of blanks) b.under = heads.findLast((h) => h.start < order(b))?.said ?? null;
  return {
    kind: 'docx', blanks,
    async fill(answers) {
      const edits = [];
      const lines = new Map();
      for (const b of blanks) {
        const answer = answers[b.id];
        if (!answer) continue;
        if (b.how.cell) {
          const p = b.how.under ? b.how.cell.paragraphs.findLast((x) => !x.empty && letters(text(x))) : b.how.cell.paragraphs[0], run = `<w:r><w:t xml:space="preserve">${b.how.under ? ' ' : ''}${escape(answer)}</w:t></w:r>`;
          edits.push(p.empty ? { start: p.start, end: p.end, text: xml.slice(p.start, p.end).replace(/\s*\/>$/, '>') + run + '</w:p>' } : { start: p.close, end: p.close, text: run });
        } else lines.set(b.how.p, [...(lines.get(b.how.p) || []), { ...b.how, answer }]);
      }
      for (const [p, all] of lines) {
        let at = 0;
        for (const t of p.texts) {
          const from = at, to = at + t.text.length;
          let out = '', pos = from, touched = false;
          for (const l of all) {
            if (l.to <= from || l.from >= to) continue;
            touched = true;
            out += t.text.slice(pos - from, Math.max(l.from, pos) - from);
            // The answer goes where the blank starts. What is left of the blank in later pieces is dropped.
            if (l.from >= from) out += ` ${l.answer} `;
            pos = Math.min(l.to, to);
          }
          if (touched) edits.push({ start: t.start, end: t.end, text: `<w:t xml:space="preserve">${escape(out + t.text.slice(pos - from))}</w:t>` });
          at = to;
        }
      }
      let next = xml;
      for (const e of edits.sort((a, b) => b.start - a.start)) next = next.slice(0, e.start) + e.text + next.slice(e.end);
      return { bytes: zipSync({ ...files, 'word/document.xml': strToU8(next) }), left: [] };
    },
  };
}

// PDF

const spaced = (name) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_.\-[\]]+/g, ' ').replace(/\b(txt|text|field|fld|form\d*|topmostsubform|page\d*|\d+)\b/gi, ' ').replace(/\s+/g, ' ').trim();

async function pdfForm(bytes, tools) {
  let doc;
  try { doc = await PDFDocument.load(bytes); } catch { throw new Unreadable("It is locked or damaged, so it can't be filled."); }
  const blanks = [];
  const add = (label, how) => { const l = label.replace(/\s+/g, ' ').replace(/[\s:\-–]+$/, '').trim(); if (letters(l)) blanks.push({ id: `b${blanks.length + 1}`, label: l.slice(-160), how }); };
  for (const field of doc.getForm().getFields()) {
    if (field instanceof PDFSignature) { add(spaced(field.getName()) || 'Signature', { sign: true }); continue; }
    if (!(field instanceof PDFTextField || field instanceof PDFDropdown || field instanceof PDFCheckBox)) continue;
    // The tip a form shows for a field is its label in words. Its name is often a code.
    const tip = field.acroField.dict.lookup(PDFName.of('TU'));
    if (!(field instanceof PDFCheckBox)) add((tip?.decodeText?.() || '').trim() || spaced(field.getName()), { field });
  }
  if (!blanks.length) {
    for (const page of await pdfPages(bytes, { ...tools, scan: null })) {
      if (page.rotated) continue;
      for (const line of page.lines) {
        let label = [];
        for (const w of line) {
          let from = 0;
          for (const m of w.text.matchAll(/_{3,}|\.{5,}|…{2,}/g)) {
            const each = w.at.w / w.text.length;
            add([...label, w.text.slice(from, m.index)].join(' '), { page: page.number, x: w.at.x + m.index * each, y: w.at.y, w: m[0].length * each, size: w.at.size });
            from = m.index + m[0].length; label = [];
          }
          label.push(w.text.slice(from));
        }
      }
    }
  }
  return {
    kind: 'pdf', blanks,
    async fill(answers) {
      const out = await PDFDocument.load(bytes), font = await out.embedFont(StandardFonts.Helvetica), left = [];
      const can = new Set(font.getCharacterSet());
      for (const b of blanks) {
        const answer = answers[b.id];
        if (!answer) continue;
        if ([...answer].some((c) => !can.has(c.codePointAt(0)))) { left.push(`${b.label}: this PDF's letters can't show the answer.`); continue; }
        if (b.how.field) {
          const field = out.getForm().getField(b.how.field.getName());
          try { if (field instanceof PDFTextField) field.setText(answer); else field.select(answer); } catch { left.push(`${b.label}: the answer doesn't fit what the form allows.`); }
          continue;
        }
        if (b.how.sign) continue;
        const { page, x, y, w, size } = b.how;
        const fits = Math.min(size, 11, (w - 4) / font.widthOfTextAtSize(answer, 1));
        if (fits < 5.5) { left.push(`${b.label}: the answer is too long for its space.`); continue; }
        out.getPage(page - 1).drawText(answer, { x: x + 2, y: y + 1.5, size: fits, font });
      }
      return { bytes: await out.save(), left };
    },
  };
}

/** Opens a form: `{ kind, blanks: [{ id, label }], fill(answers) }`. `fill` gives `{ bytes, left }`, with what couldn't be put in. */
export async function openForm(name, bytes, tools) {
  const kind = kindOf(name, bytes);
  if (kind === 'docx') return docxForm(bytes);
  if (kind === 'pdf') return pdfForm(bytes, tools);
  throw new Unreadable(name.toLowerCase().endsWith('.doc') ? 'It is an old Word file. Open it in Word and save it as .docx first.' : 'Forms can be filled in Word files (.docx) and PDFs.');
}

const PERSON = ['contact', 'role', 'email', 'phone'];
// "Address" by itself belongs to whoever the form named last. These labels name somebody, and these say it is the bidder.
const WHOSE = ['address', 'pin', 'role', 'email', 'phone'];
const NAMES_SOMEBODY = /\b(name|employer|client|customer|purchaser|owner|guarantor|beneficiary|engineer|members?|partners?|sub ?contractors?|adjudicator|referee|reference|bank)\b/;
const OURS = /\b(bidders?|tenderers?|firms?|company|agency|registered|our|authori[sz]ed|signatory|contact person)\b/;
/** Each blank with what the app would put in it: `[{ id, label, field, learned, theirs, value }]`. */
export const planFor = (form, records) => { const used = new Set(); let ours = true, under = null; return form.blanks.map((b) => {
  // A new form starts with nobody named. In a long document that isn't enough to go on.
  if ((b.under ?? null) !== under) { under = b.under ?? null; used.clear(); ours = form.blanks.length <= 40; }
  const a = b.how.sign ? { theirs: true } : { ...about(b.label, records.learned.labels) };
  // A form may ask for a second person under the same labels. Their details are filled once, and the rest is left open.
  const again = PERSON.includes(a.field) && used.has(a.field);
  used.add(a.field);
  const key = labelKey(b.label);
  if (['name', 'contact'].includes(a.field)) ours = true;
  else if (WHOSE.includes(a.field)) { if (!ours && !OURS.test(key)) delete a.field; } else if (!a.field && NAMES_SOMEBODY.test(key)) ours = false;
  // The company file holds an average, not the turnover of a named year.
  if (again || (a.field === 'turnover' && /\d{4}/.test(b.label))) delete a.field;
  const saved = a.field && records.company[a.field];
  return { id: b.id, label: b.label, under: b.under ?? null, ...a, value: saved ? written(a.field, saved) : '' };
}); };
