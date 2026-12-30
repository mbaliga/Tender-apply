// Opens the built shell on Linux and checks what it adds: that a request leaves by its own way, and that it can't write
// anywhere that nobody picked. Needs tauri-driver and WebKitWebDriver. Give the app's path; add `online` to ask the
// World Bank for real.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
const [, , application, online] = process.argv;
const driver = spawn('tauri-driver', [], { stdio: 'inherit' });
const wire = async (path, body, method = body ? 'POST' : 'GET') => { const r = await (await fetch(`http://127.0.0.1:4444${path}`, { method, body: body && JSON.stringify(body) })).json(); if (r.value?.error) throw new Error(`${r.value.error}: ${r.value.message}`); return r.value; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let code = 1, id;
try {
  for (let n = 0; ; n++) { try { await fetch('http://127.0.0.1:4444/status'); break; } catch (e) { if (n > 40) throw e; await wait(250); } }
  id = (await wire('/session', { capabilities: { alwaysMatch: { 'tauri:options': { application } } } })).sessionId;
  await wire(`/session/${id}/timeouts`, { script: 60000 });
  const run = (script) => wire(`/session/${id}/execute/async`, { script: `const done = arguments[0]; (async () => { ${script} })().then(done, (e) => done('ERROR ' + (e?.message ?? e)));`, args: [] });
  for (let n = 0; n < 40 && !(await run("return document.querySelector('h1')?.textContent")); n++) await wait(250);
  assert.equal(await run("return document.querySelector('h1').textContent"), 'Add your first tender');
  assert.equal(await run('return typeof __TAURI__.http.fetch + typeof __TAURI__.dialog.save + typeof __TAURI__.fs.writeFile + typeof __TAURI__.path.join'), 'function'.repeat(4));
  const stray = await run("await __TAURI__.fs.writeFile('/tmp/tender-docket-stray', new Uint8Array([1])); return 'written'");
  assert.match(stray, /forbidden path/i, stray);
  assert.match(await run("await __TAURI__.http.fetch('http://example.com/'); return 'asked'"), /not allowed/i);
  const press = (words) => run(`const b = [...document.querySelectorAll('button')].find((b) => b.textContent.includes(${JSON.stringify(words)})); if (!b) return 'no button ${words}'; b.click(); return 'ok'`);
  if (online) {
    await press('Connections');
    await run("[...document.querySelectorAll('.source')].find((s) => s.textContent.includes('World Bank')).querySelector('.do button').click()");
    await run("document.querySelector('.source form .act').click()");
    let said = ''; for (let n = 0; n < 60 && !said.includes('World Bank:'); n++) { await wait(1000); said = await run("return document.getElementById('say').textContent"); }
    console.log(said); assert.match(said, /World Bank: \d+ read/);
  } else console.log('A request, as the shell answers it here:', await run("const r = await __TAURI__.http.fetch('https://registry.npmjs.org/'); return r.status"));
  assert.equal(await press('Tenders'), 'ok'); await press('Try it with practice tenders'); await wait(4000);
  if (!online) assert.equal(await run("return document.querySelector('h1').textContent"), '1 tender to decide on');
  console.log('The shell is fine'); code = 0;
} catch (e) { console.log(e.message); }
if (id) await wire(`/session/${id}`, null, 'DELETE').catch(() => {});
driver.kill(); process.exit(code);
