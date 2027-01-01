// The whole app with practice data alone, in one file. PDFs are read on the page's own thread, and scans aren't read.
import * as lib from 'pdfjs-dist/legacy/build/pdf.mjs';
import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import { start } from './screens.js';
globalThis.pdfjsWorker = worker;
const tools = { pdfjs: { getDocument: (o) => lib.getDocument(o) }, loadPdf: async () => {}, fetch: (...a) => fetch(...a), inShell: false, scan: null, preview: true };
start({ open: null, tools });
