// Asks the sources that answer without a key, for real, and prints what the app would make of the answers.
import { sourceOf, look } from '../src/sources.js';
const today = new Date().toISOString().slice(0, 10);
let bad = 0;
for (const id of ['worldbank', 'tenderpulse']) {
  try {
    const { found, sample } = await look(sourceOf(id), {}, {}, { today, fetcher: fetch });
    console.log(`${id}: ${found.length} read${sample ? ', marked as samples' : ''}`);
    for (const { notice: n } of found.slice(0, 5)) console.log('  ', n.closes, '|', n.place, '|', n.value, '|', n.title.slice(0, 110));
    if (!found.length) bad++;
  } catch (e) { bad++; console.log(`${id}: ${e.message}`); }
}
process.exitCode = bad ? 1 : 0;
