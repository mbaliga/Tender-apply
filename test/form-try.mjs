// Opens the World Bank's own bidding documents and lists what the app finds to fill in them.
import { readFileSync } from 'node:fs';
import { openForm, planFor } from '../src/forms.js';
import { readFile } from '../src/read.js';
import { readAsks } from '../src/asks.js';
import { empty } from '../src/records.js';
for (const f of process.argv.slice(2)) {
  const bytes = new Uint8Array(readFileSync(f)), t0 = Date.now();
  try {
    const form = await openForm(f, bytes, {}), r = empty();
    r.company = { name: 'Example Electricals Pvt Ltd', started: '2016-06-12', address: '14 Example Road, Hyderabad', contact: 'A. Person', role: 'Director', email: 'bids@example.com', phone: '9876543210', pan: 'ABCDE1234F', turnover: '6200000' };
    const plan = planFor(form, r);
    console.log(`== ${f}: ${plan.length} blanks, ${plan.filter((b) => b.value).length} filled, ${plan.filter((b) => b.theirs).length} theirs, ${Date.now() - t0} ms`);
    for (const b of plan.slice(0, 400)) console.log('  ', b.theirs ? 'THEIRS' : b.value ? `= ${b.value}` : '-', '|', b.label.slice(0, 110), '|', JSON.stringify(b.how ?? form.blanks.find((x) => x.id === b.id)?.how ?? '').slice(0, 60));
    const { bytes: out, left } = await form.fill(Object.fromEntries(plan.map((b) => [b.id, b.value])));
    console.log('filled file', out.length, 'left', left.length); const read = await readFile('x.docx', out, {}); console.log('asks', JSON.stringify(readAsks(read.pages.map((p) => ({ page: p.page, text: p.text }))).facts).slice(0, 900));
  } catch (e) { console.log(f, e.stack.slice(0, 500)); }
}
