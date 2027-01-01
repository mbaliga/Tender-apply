// Walks a practice bid through the built app in each browser engine, then a real desk, offline too. Safari's engine
// stands in for iPhone and Mac, but it isn't a phone. Needs `npm run build`, and Playwright: `npm i --no-save playwright`.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const playwright = createRequire(process.env.PLAYWRIGHT || import.meta.url)('playwright' + (process.env.PLAYWRIGHT ? '-core' : ''));
const server = spawn(process.execPath, ['build.mjs', '--serve'], { env: { ...process.env, PORT: '8431', TENDERS: 'test/fixtures/tenders.json' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => server.stdout.on('data', (d) => String(d).includes('Open http') && r()));
const home = 'http://localhost:8431/';
let failed = 0;
for (const name of (process.argv[2] || 'chromium,firefox,webkit').split(',')) {
  const browser = await playwright[name].launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM, args: ['--no-sandbox', '--headless=shell'] } : {});
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } }), page = await context.newPage(), errors = [];
    page.setDefaultTimeout(20000);
    page.on('pageerror', (e) => errors.push(e.message));
    const press = (words, n = 0) => page.locator('button', { hasText: words }).nth(n).click();
    const sees = (words) => page.locator('main', { hasText: words }).waitFor();
    await page.goto(home); await sees('2 tenders to decide on'); // the day's list comes by itself
    await press('Try it with practice tenders'); await sees('1 tender to decide on');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'wider than the screen');
    await press('Look for tenders'); await sees('4 tenders to decide on');
    await press('Rewiring of the district library'); await press('We won'); await sees('Won');
    await press('Tenders'); await press('Electrical maintenance at the bus station'); await sees('2 things to get ready');
    await press('Use the practice form'); await sees('10 of 11 blanks filled'); await press('Fill the form'); await sees('Annexure II filled.docx');
    await press('Leave practice');
    // A real desk, with a photographed page of made-up text.
    await press('Type one in'); await page.fill('[name=title]', 'Repair of electrical panels'); await page.fill('[name=closes]', '2099-01-20T15:00'); await press('Add tender'); await sees('Find these out first');
    await press('Paste its words'); await page.fill('main textarea', 'Average annual turnover of Rs. 1.2 crore.'); await press('Read it'); await sees('turnover of ₹1,20,00,000');
    const picture = await page.evaluate(() => { const c = Object.assign(document.createElement('canvas'), { width: 1200, height: 400 }), x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 1200, 400); x.fillStyle = '#111'; x.font = '34px Arial'; x.fillText('Earnest Money Deposit of Rs. 25,000 by demand draft.', 60, 120); x.fillText('The bidder must have 3 years of experience.', 60, 220); return c.toDataURL('image/png').split(',')[1]; });
    await page.locator('label.file', { hasText: 'Add another' }).locator('input').setInputFiles({ name: 'page.png', mimeType: 'image/png', buffer: Buffer.from(picture, 'base64') });
    await sees('bid security of ₹25,000');
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await sees('Repair of electrical panels');
    // WebKit's test build refuses every load while it plays offline, the service worker's included.
    if (name !== 'webkit') { await context.setOffline(true); await page.reload(); await sees('Repair of electrical panels'); }
    assert.deepEqual(errors, []);
    console.log(`${name}: fine${name === 'webkit' ? ' (offline not tried)' : ''}`);
  } catch (e) { failed++; console.log(`${name}: ${e.message.split('\n').slice(0, 6).join('\n  ')}`); }
  await browser.close();
}
server.kill();
process.exitCode = failed ? 1 : 0;
