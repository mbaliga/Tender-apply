import { Store, browserStorage } from '../store.js';
import { Desk } from '../desk.js';
import { scanner } from '../scan.js';
import { LIVE } from '../sources.js';
import { inShell, fetcher } from '../shell.js';
import { start } from './screens.js';

/** The PDF reader, loaded the first time a PDF comes in. */
const pdfjs = {
  assets: Object.fromEntries([['cMapUrl', 'cmaps'], ['standardFontDataUrl', 'standard_fonts'], ['wasmUrl', 'wasm']].map(([k, d]) => [k, new URL(`pdf/${d}/`, document.baseURI).href])),
  getDocument: null,
};
async function loadPdf() {
  if (pdfjs.getDocument) return;
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  lib.GlobalWorkerOptions.workerSrc = new URL('pdf/worker.js', document.baseURI).href;
  pdfjs.getDocument = (o) => lib.getDocument({ ...o, cMapPacked: true });
}

const languages = () => localStorage.getItem('scan languages') || 'eng';
// A build with the day's list beside it reads that one. Every other build asks the live app for it.
const tools = { home: __DATA__ && !inShell ? document.baseURI : LIVE, pdfjs, loadPdf, fetch: fetcher, inShell, scan: null };
let say = () => {};
tools.scan = scanner(languages, (words) => say(words, true));

const open = async () => new Desk(await new Store(await browserStorage('tender-docket')).open(), tools);
start({ open, tools }).then((app) => { say = app.say; });

// The shell carries the files itself. In a browser, the service worker keeps them for use offline.
if ('serviceWorker' in navigator && !inShell && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').then((r) => {
    const offer = (w) => w?.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) dispatchEvent(new CustomEvent('fresh version', { detail: w })); });
    if (r.waiting && navigator.serviceWorker.controller) dispatchEvent(new CustomEvent('fresh version', { detail: r.waiting }));
    r.addEventListener('updatefound', () => offer(r.installing));
  }).catch(() => {});
}
