// The process as a picture, drawn from the same definition the engine runs. Steps go down the page. A curve on the right
// is a way back or a way past.
import { definition, stepsFor } from '../bid.js';
import { mark, part } from './marks.js';

export function flow(process, waiting) {
  const { edges } = definition(process), steps = stepsFor(process), row = 76, top = 8;
  const at = new Map([...steps.map((s) => s.id), 'end'].map((id, i) => [id, i]));
  const box = document.createElement('div');
  box.className = 'steps';
  const svg = part('svg', { width: 210, height: row * steps.length + 20, class: 'ways', 'aria-hidden': 'true' });
  const y = (id) => top + at.get(id) * row + 14;
  const lanes = [], said = [];
  for (const e of edges.filter((e) => at.has(e.fromNodeId) && at.has(e.toNodeId) && e.toNodeId !== 'end' && Math.abs(at.get(e.toNodeId) - at.get(e.fromNodeId)) !== 1 || (at.get(e.toNodeId) - at.get(e.fromNodeId) === -1)).sort((a, b) => Math.abs(at.get(a.toNodeId) - at.get(a.fromNodeId)) - Math.abs(at.get(b.toNodeId) - at.get(b.fromNodeId)))) {
    const from = y(e.fromNodeId), to = y(e.toNodeId), [low, high] = [Math.min(from, to), Math.max(from, to)];
    let lane = 0;
    while (lanes.some((l) => l.lane === lane && l.low <= high + 4 && l.high >= low - 4)) lane++;
    lanes.push({ lane, low, high });
    const out = 26 + lane * 30, r = 12, down = to > from ? 1 : -1;
    svg.append(part('path', { d: `M4 ${from + 7 * down}H${out - r}q${r} 0 ${r} ${r * down}V${to - r * down - 6 * down}q0 ${r * down} ${-r} ${r * down}H9`, class: down > 0 ? 'past' : 'back' }), part('path', { d: `M14 ${to - 6 * down - 4.5}l-6 4.5 6 4.5`, class: 'tip-end' }));
    const words = part('text', { x: out + 7, y: from + 7 * down + (down > 0 ? 18 : -10) });
    words.textContent = e.label; said.push(words);
  }
  svg.append(...said);
  const list = document.createElement('ol');
  steps.forEach((s) => {
    const li = document.createElement('li'), who = s.category === 'HUMAN_DECISION' ? 'You' : s.id === 'ai' ? 'AI' : 'The app';
    const head = document.createElement('div'); head.className = 'stand';
    head.append(mark(s.category === 'HUMAN_DECISION' ? 'yours' : 'full', 20), Object.assign(document.createElement('b'), { textContent: s.name }), Object.assign(document.createElement('small'), { textContent: who + (waiting[s.id] ? `, ${waiting[s.id]} here now` : '') }));
    li.append(head, Object.assign(document.createElement('p'), { textContent: s.does }));
    // On a narrow screen there is no room for the curves, so the ways out are said instead.
    for (const e of edges.filter((e) => e.fromNodeId === s.id && at.has(e.toNodeId) && e.toNodeId !== 'end' && at.get(e.toNodeId) - at.get(s.id) !== 1)) li.append(Object.assign(document.createElement('p'), { className: 'way', textContent: `${e.label}: ${at.get(e.toNodeId) < at.get(s.id) ? 'back' : 'on'} to ${steps.find((x) => x.id === e.toNodeId).name}` }));
    list.append(li);
  });
  box.append(list, svg);
  return box;
}
