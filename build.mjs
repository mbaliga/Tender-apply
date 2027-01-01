// Builds the app into dist/: one page, its scripts, the PDF and scan readers it loads when they are needed, and the
// service worker that keeps it working offline. `--serve` builds and serves it on this computer. `--single` also writes
// dist/practice.html, one file that holds only practice, for showing it where nothing can be installed.
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { join, extname } from 'node:path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
// The day's open tenders, where scripts/tenders.mjs has fetched them. They aren't part of the app's own files, because they change daily.
const list = [process.env.TENDERS, 'data/tenders.json'].find((f) => f && existsSync(f));
// The Bedrock library can also look for AWS sign-ins on a server. This app gives it a key, so those parts stay out.
const leaveOut = { name: 'leave-out', setup(b) {
  b.onResolve({ filter: /^@aws-sdk\/credential-providers$|^@smithy\/eventstream-serde-node$/ }, (a) => ({ path: a.path, namespace: 'none' }));
  b.onLoad({ filter: /bedrock-sdk[\\/]core[\\/](aws-)?auth\.mjs$/ }, () => ({ contents: 'export const getAuthHeaders = () => { throw new Error("no AWS sign-in here"); };' }));
  b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export const fromNodeProviderChain = () => { throw new Error("no AWS sign-in here"); }; export class EventStreamMarshaller { constructor() {} }' }));
} };
const common = { bundle: true, minify: true, format: 'esm', target: ['es2022', 'safari16.4'], legalComments: 'linked', define: { __VERSION__: JSON.stringify(pkg.version), __BUILD__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) ?? 'local'), __DATA__: String(!!list) }, plugins: [leaveOut], logLevel: 'warning' };

rmSync('dist', { recursive: true, force: true });
cpSync('public', 'dist', { recursive: true });
await build({ ...common, entryPoints: { app: 'src/ui/app.js' }, outdir: 'dist', splitting: true, chunkNames: 'part-[hash]' });
await build({ ...common, entryPoints: ['src/ui/app.css'], outfile: 'dist/app.css' });

const pdf = 'node_modules/pdfjs-dist';
mkdirSync('dist/pdf', { recursive: true });
cpSync(`${pdf}/legacy/build/pdf.worker.min.mjs`, 'dist/pdf/worker.js');
for (const d of ['cmaps', 'standard_fonts', 'wasm']) cpSync(`${pdf}/${d}`, `dist/pdf/${d}`, { recursive: true });
mkdirSync('dist/scan', { recursive: true });
cpSync('node_modules/tesseract.js/dist/worker.min.js', 'dist/scan/worker.min.js');
for (const f of ['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'tesseract-core-relaxedsimd-lstm.wasm.js']) cpSync(`node_modules/tesseract.js-core/${f}`, `dist/scan/${f}`);
for (const l of ['eng', 'hin', 'tel']) cpSync(`node_modules/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, `dist/scan/${l}.traineddata.gz`);

const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const all = walk('dist').map((p) => p.slice(5).replaceAll('\\', '/')).filter((p) => !p.endsWith('.txt') && p !== 'sw.js');
// The page and its scripts are kept from the first visit. The PDF fonts and the scan reader are big, so they are kept
// when they are first used.
const first = all.filter((p) => !p.startsWith('scan/') && !p.startsWith('pdf/') || p === 'pdf/worker.js');
const stamp = createHash('sha256').update(all.map((p) => createHash('sha256').update(readFileSync(join('dist', p))).digest('hex')).join()).digest('hex').slice(0, 12);
writeFileSync('dist/sw.js', readFileSync('src/sw.js', 'utf8').replace('__STAMP__', stamp).replace('__FIRST__', JSON.stringify(first.filter((p) => p !== 'index.html'))));

if (list) { mkdirSync('dist/data', { recursive: true }); cpSync(list, 'dist/data/tenders.json'); }

if (process.argv.includes('--single')) {
  const out = await build({ ...common, entryPoints: ['src/ui/practice-only.js'], write: false, format: 'iife', legalComments: 'none', define: { ...common.define, 'import.meta.url': '""' } });
  const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script').replaceAll('<!--', '<\\!--').replaceAll('\uFFFD', '\\uFFFD');
  const css = readFileSync('dist/app.css', 'utf8');
  writeFileSync('dist/practice.html', `<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>Tender Docket, practice</title>\n<meta name="claude:search" content="Tender Docket in practice: a working app that finds tenders, runs each bid as a process, fills its forms and learns from results. Every tender and company in it is made up. Quiet pages with large day counts and small cell marks.">\n<style>${css}</style>\n</head>\n<body>\n<header><nav id="nav" aria-label="Main"></nav></header>\n<main id="main" tabindex="-1"></main>\n<p id="say" role="status" aria-live="polite"></p>\n<script>${js}</script>\n</body>\n</html>\n`);
}
console.log(`Built ${pkg.version} (${stamp}): ${all.length} files, ${(all.reduce((s, p) => s + statSync(join('dist', p)).size, 0) / 1e6).toFixed(1)} MB, ${(first.reduce((s, p) => s + statSync(join('dist', p)).size, 0) / 1e6).toFixed(1)} MB of it at the first visit`);

if (process.argv.includes('--serve')) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.json': 'application/json' };
  const port = Number(process.env.PORT || 8420);
  createServer((q, r) => {
    const path = decodeURIComponent(new URL(q.url, 'http://x').pathname), file = path === '/' ? 'index.html' : path.slice(1);
    if (!all.includes(file) && !['index.html', 'sw.js', 'practice.html', 'data/tenders.json'].includes(file)) { r.writeHead(404).end(); return; }
    r.writeHead(200, { 'Content-Type': types[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(readFileSync(join('dist', file)));
  }).listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port}`));
}
