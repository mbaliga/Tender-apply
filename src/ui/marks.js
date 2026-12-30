// The app's marks: one plant cell in different states. Shape says the state, so colour never has to. Weight and words say it too.
const SVG = 'http://www.w3.org/2000/svg';
const CELL = 'M6.2 2.2h7.1c.9 0 1.6.4 2.1 1.1l2.2 3.6c.3.6.4 1.2.2 1.9l-1.6 5.6c-.3 1-1.1 1.6-2.1 1.8l-5.9 1.1c-.9.2-1.8-.1-2.4-.8l-3.2-3.7c-.5-.6-.7-1.3-.6-2.1l.9-5.8c.2-1.5 1.4-2.7 3.3-2.7Z';
const part = (tag, props) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(props)) n.setAttribute(k, v); return n; };
const line = { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' };
const SHAPES = {
  // Whole and full: ready, done, in your favour.
  full: () => [part('path', { d: CELL, fill: 'currentColor' }), part('circle', { cx: 10.4, cy: 9.4, r: 2.3, fill: 'var(--ground)' })],
  // Its wall is broken: missing, or against you.
  broken: () => [part('path', { ...line, d: CELL, 'stroke-dasharray': '11 5.6', 'stroke-width': 2.4 })],
  // Half gone: runs out too soon.
  half: () => { const id = `h${Math.random().toString(36).slice(2)}`; const c = part('clipPath', { id }); c.append(part('rect', { x: 0, y: 10, width: 20, height: 10 })); return [c, part('path', { d: CELL, fill: 'currentColor', 'clip-path': `url(#${id})` }), part('path', { ...line, d: CELL })]; },
  // A wall and a nucleus, nothing in between yet: to look at.
  open: () => [part('path', { ...line, d: CELL }), part('circle', { cx: 10.2, cy: 9.6, r: 2.4, fill: 'currentColor' })],
  // A pen stroke across it: yours to do.
  yours: () => [part('path', { ...line, d: CELL }), part('path', { ...line, d: 'M7 13.2 13 6.4' })],
  // An empty wall: still to come.
  empty: () => [part('path', { ...line, d: CELL, 'stroke-width': 1.2 })],
  none: () => [part('path', { ...line, d: 'M6 10h8' })],
};
export function mark(name, size = 20) {
  const svg = part('svg', { viewBox: '0 0 20 20', width: size, height: size, class: 'mark', 'aria-hidden': 'true' });
  svg.append(...SHAPES[name]());
  return svg;
}
export { part };
