// Reads what a person gives the app: a PDF, a Word file, a saved e-mail, a web page, a photo or plain text. It opens no
// link. A scan is read on the device too, by Tesseract. The host passes in the PDF library and the scan reader.
import PostalMime from 'postal-mime';
import { unzipSync, strFromU8 } from 'fflate';
import { lines, lineText, byLabel, readNotices, LABELS, notice, money, moment } from '../shared-libraries/web/docket-kit/index.js';

export class Unreadable extends Error {}

const starts = (bytes, text) => bytes.length >= text.length && [...text].every((c, i) => bytes[i] === c.charCodeAt(0));
const ends = (name, ...of) => of.some((e) => name.toLowerCase().endsWith(e));
export const kindOf = (name, bytes) => (starts(bytes, '%PDF-') ? 'pdf' : starts(bytes, 'PK') && ends(name, '.docx') ? 'docx' : ends(name, '.eml') ? 'mail' : ends(name, '.html', '.htm') ? 'web'
  : starts(bytes, '\x89PNG') || starts(bytes, '\xff\xd8\xff') || ends(name, '.webp') ? 'photo' : ends(name, '.txt') ? 'text' : null);

/** A web page's words. A table's row becomes "first: second", which is how alerts set out their parts. */
export function plainText(html) {
  const named = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };
  return html.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/\s+/g, ' ')
    .replace(/:?\s*<\/t[dh]>\s*<t[dh]\b[^>]*>/gi, ': ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6]|table)>/gi, '\n').replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff))).replace(/&(nbsp|lt|gt|quot|apos|amp);/g, (_, n) => named[n])
    .split('\n').map((l) => l.trim()).join('\n');
}

/** A PDF's text pieces cut into words, each with its place in points from the bottom left, and as shares of the page. */
function wordsOf(item, view) {
  const [a, b, , d, x, y] = item.transform;
  const size = Math.hypot(b, d) || Math.abs(d) || 10;
  const each = item.str.length ? item.width / item.str.length : 0;
  const [left, bottom, right, top] = view, w = right - left, h = top - bottom;
  const share = (v) => Math.min(1, Math.max(0, v));
  return [...item.str.matchAll(/\S+/g)].map((m) => {
    const from = x + m.index * each, to = from + m[0].length * each;
    return { text: m[0], at: { x: from, y, w: to - from, size: Math.min(size, 40) }, box: [share((from - left) / w), share((top - y - size) / h), share((to - left) / w), share((top - y) / h)] };
  }).filter(() => Math.abs(b) < Math.abs(a) * .1 + 1e-6 || a === 0);
}

/** Pages as `{ number, lines, text }`. [scan] reads a page's picture, for pages with no text in them. */
export async function pdfPages(bytes, { pdfjs, scan, most = 400, onPage }) {
  let doc;
  const task = pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, ...(pdfjs.assets || {}) });
  try { doc = await task.promise; } catch (e) { throw new Unreadable(e?.name === 'PasswordException' ? 'It is locked with a password.' : "It can't be opened as a PDF."); }
  const pages = [];
  try {
    for (let number = 1; number <= Math.min(doc.numPages, most); number++) {
      const page = await doc.getPage(number);
      const content = await page.getTextContent();
      let found = lines(content.items.filter((i) => i.str?.trim()).flatMap((i) => wordsOf(i, page.view)));
      let scanned = false;
      if (!found.length && scan) { onPage?.(number, doc.numPages); found = lines(await scan.pdfPage(page)); scanned = true; }
      pages.push({ number, lines: found, text: found.map(lineText).join('\n'), rotated: page.rotate % 360 !== 0, scanned });
      page.cleanup();
    }
  } finally { await task.destroy(); }
  return pages;
}

const decode = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({ lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[n]));

/** A Word file's own words, a line for each paragraph and "first: second" for a table's row. */
export function docxText(bytes) {
  let xml;
  try { xml = strFromU8(unzipSync(bytes, { filter: (f) => f.name === 'word/document.xml' && f.originalSize < 60e6 })['word/document.xml']); } catch { throw new Unreadable("It can't be opened as a Word file."); }
  return decode(xml.replace(/<\/w:p>\s*<\/w:tc>\s*<w:tc\b[^>]*>/g, ': ').replace(/<w:(tab|br|cr)\b[^>]*\/>/g, ' ').replace(/<\/w:p>/g, '\n').replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, '').replace(/<[^>]*>/g, ''))
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

/**
 * A bid document from GeM. It prints each label in Hindi and English with the value beside it and no colon between, so the
 * usual reading misses it. Written from the wordings of a public GeM bid.
 */
function gemBid(name, read) {
  const text = read.pages.slice(0, 3).map((p) => p.text).join('\n'), id = /Bid Number\b[^\n]{0,40}?(GEM\/\d{4}\/[A-Z]{1,3}\/\d+)/i.exec(text)?.[1];
  if (!id) return null;
  const line = (label) => new RegExp(`${label}[ \\t:]*([^\\n]+)`, 'i').exec(text)?.[1].trim() || null;
  const time = (label) => { const m = new RegExp(`${label}\\D{0,40}(\\d\\d-\\d\\d-\\d{4})[ \\t]+(\\d\\d:\\d\\d)`, 'i').exec(text); return m ? moment(`${m[1]} ${m[2]}`) : null; };
  const item = line('Item Category'), issuer = [line('Organisation Name'), line('Department Name'), line('Ministry\\/State Name')].find(Boolean);
  return notice({ title: item?.slice(0, 300) ?? `GeM bid ${id}`, reference: id, issuer, category: 'GeM bid', value: money(/Estimated Bid Value\D{0,20}([\d,]+(?:\.\d+)?)/i.exec(text)?.[1] ?? ''), closes: time('Bid End Date\\/Time'), opens: time('Bid Opening Date\\/Time'), seenIn: name });
}

/** Every page of words in a file: `{ pages: [{ page, text, lines? }], scanned }`. */
export async function readFile(name, bytes, tools) {
  switch (kindOf(name, bytes)) {
    case 'pdf': {
      const pages = await pdfPages(bytes, tools);
      if (pages.every((p) => !p.lines.length)) throw new Unreadable('It is a scan, and no words could be read in it.');
      return { pages: pages.map((p) => ({ page: p.number, text: p.text, lines: p.lines })), scanned: pages.some((p) => p.scanned) };
    }
    case 'photo': {
      if (!tools.scan) throw new Unreadable("Photos can't be read here.");
      const found = lines(await tools.scan.photo(bytes));
      if (!found.length) throw new Unreadable('No words could be read in the photo.');
      return { pages: [{ page: 1, text: found.map(lineText).join('\n'), lines: found }], scanned: true };
    }
    case 'docx': return { pages: [{ page: 1, text: docxText(bytes) }], scanned: false };
    case 'mail': {
      const mail = await PostalMime.parse(bytes).catch(() => { throw new Unreadable("It can't be read as an e-mail."); });
      return { pages: [{ page: 1, text: mail.text?.trim() || '' }, { page: 1, text: mail.html ? plainText(mail.html) : '' }], subject: mail.subject, mail: true, scanned: false };
    }
    case 'web': return { pages: [{ page: 1, text: plainText(new TextDecoder().decode(bytes)) }], scanned: false };
    case 'text': return { pages: [{ page: 1, text: new TextDecoder().decode(bytes) }], scanned: false };
    default: throw new Unreadable("It isn't a PDF, a Word file, a photo, a saved e-mail, a web page or a text file.");
  }
}

const PARTS = { id: 'notice', title: 'Notice', fields: Object.entries(LABELS).map(([id, [label, ...alsoCalled]]) => ({ id, label, alsoCalled, type: 'TEXT' })) };
/** A tender's own particulars stand in its first pages. Further in, the same words mean other things. */
const FRONT = 5;

/** The tenders in a file that was read. */
export function noticesIn(name, read) {
  const gem = read.mail ? null : gemBid(name, read);
  if (gem) return [gem];
  if (read.mail) {
    const from = read.subject ? `e-mail “${read.subject}”` : name;
    const plain = readNotices(read.pages[0].text, from);
    return plain.length ? plain : readNotices(read.pages[1].text, from);
  }
  const placed = read.pages.filter((p) => p.lines);
  if (!placed.length) return read.pages.flatMap((p) => readNotices(p.text, name));
  const found = byLabel({ document: name, pages: placed.slice(0, FRONT).map((p) => ({ number: p.page, lines: p.lines })) }, PARTS);
  if (!found.title && !found.reference) return [];
  const on = [...new Set(Object.values(found).map((a) => a.evidence.page))].sort((a, b) => a - b).join(', ');
  return readNotices(Object.entries(found).map(([part, a]) => `${LABELS[part][0]}: ${a.value}`).join('\n'), `${name}, page ${on}`);
}
