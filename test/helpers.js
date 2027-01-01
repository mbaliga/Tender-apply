// Made-up files for the tests: a Word form cut into pieces the way Word cuts them, and PDFs with and without form fields.
import { zipSync, strToU8 } from 'fflate';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const run = (t) => `<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`;
export const p = (...pieces) => `<w:p w:rsidR="00A1"><w:pPr><w:jc w:val="left"/></w:pPr>${pieces.map(run).join('')}</w:p>`;
const cell = (t) => `<w:tc><w:tcPr><w:tcW w:w="100"/></w:tcPr>${t === null ? '<w:p w:rsidR="00B2"/>' : p(t)}</w:tc>`;
export const row = (...cells) => `<w:tr>${cells.map(cell).join('')}</w:tr>`;
export const docx = (...body) => zipSync({
  '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
  '_rels/.rels': strToU8('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),
  'word/document.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body.join('')}</w:body></w:document>`),
});

export async function pdf(...pages) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) { const page = doc.addPage([595, 842]); lines.forEach((l, i) => { for (const m of l.matchAll(/\S+( \S+)*/g)) page.drawText(m[0], { x: 50 + m.index * 6, y: 780 - i * 24, size: 11, font }); }); }
  return doc.save();
}
export async function pdfWithFields() {
  const doc = await PDFDocument.create(), page = doc.addPage(), form = doc.getForm();
  ['bidder_name', 'txtPAN', 'price.total'].forEach((n, i) => form.createTextField(n).addToPage(page, { x: 50, y: 700 - i * 40 }));
  return doc.save();
}
