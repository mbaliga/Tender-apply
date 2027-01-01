// Opens real bidding documents and prints what the app would fill, by form. CI fetches them; they aren't kept here.
import { readFileSync } from 'node:fs';
import { openForm, planFor } from '../src/forms.js';
import { empty } from '../src/records.js';
const r = empty();
r.company = { name: 'Example Electricals Pvt Ltd', started: '2016-06-12', address: '14 Example Road, Hyderabad', contact: 'A. Person', role: 'Director', email: 'bids@example.com', phone: '9876543210' };
for (const f of process.argv.slice(2)) {
  const form = await openForm(f, new Uint8Array(readFileSync(f)), {}), plan = planFor(form, r);
  const { bytes, left } = await form.fill(Object.fromEntries(plan.map((b) => [b.id, b.value])));
  const again = await openForm(f, bytes, {});
  console.log(`== ${f}: ${plan.length} blanks in ${new Set(plan.map((b) => b.under)).size} forms, ${plan.filter((b) => b.value).length} filled, ${plan.filter((b) => b.theirs).length} left for the bidder. After filling, ${again.blanks.length} blanks are left.`);
  for (const b of plan.filter((x) => x.value)) console.log(`  ${b.under} | ${b.label.slice(0, 60)} = ${b.value}`);
  if (left.length) console.log(left);
}
