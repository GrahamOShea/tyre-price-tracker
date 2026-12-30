// The tyre in the header. It is drawn to the true proportions of the size typed, and it has weight:
// it speeds up while shops are being checked and coasts to a stop afterwards.
const NS = 'http://www.w3.org/2000/svg';
const still = matchMedia('(prefers-reduced-motion: reduce)');
const svg = document.getElementById('tyre'), $ = (id) => document.getElementById(id);

const shape = (n, attrs) => { const e = document.createElementNS(NS, n); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
for (let i = 0; i < 5; i++) {
  $('spokes').append(shape('path', { d: 'M-9-16 -25-93 -11-97 -1-44 1-44 11-97 25-93 9-16Z', transform: `rotate(${i * 72})`, class: 'spoke' }),
    shape('path', { d: 'M-9-16 -25-93 -21-94 -5-18Z', transform: `rotate(${i * 72})`, class: 'spoke-edge' }));
}
for (let i = 0; i < 5; i++) $('spokes').append(shape('circle', { cx: 0, cy: -11, r: 2, transform: `rotate(${i * 72 + 36})`, class: 'nut' }));

const now = { outer: 0, rim: 0 }, goal = { width: 205, profile: 55, rim: 16 };
let turn = -140, speed = 0, driving = false, frame = 0, last = 0;

// Half a unit per millimetre: 235/45 R20 stands 720 mm tall, so its radius is drawn as 180 units.
const target = () => { const rim = goal.rim * 25.4 / 4; return { rim, outer: rim + goal.width * goal.profile / 200 }; };

function draw() {
  const { outer, rim } = now, wall = outer - rim, mid = rim + wall * 0.42;
  const set = (id, r) => $(id).setAttribute('r', r.toFixed(2));
  set('t-tread', outer - 3); set('t-rubber', outer - 5); set('t-shoulder', outer - 9);
  set('t-bead', rim + 2.5); set('t-lip', rim - 1.5); set('t-well', rim - 4); set('t-light', outer);
  set('t-wall', rim + wall / 2); $('t-wall').setAttribute('stroke-width', Math.max(1, wall - 10).toFixed(2));
  $('t-path').setAttribute('d', `M0 ${-mid}A${mid} ${mid} 0 1 1 0 ${mid}A${mid} ${mid} 0 1 1 0 ${-mid}`);
  $('t-text').setAttribute('font-size', Math.min(24, wall * 0.42).toFixed(2));
  $('t-dots').setAttribute('transform', `translate(0 ${-(outer - 14)})`);
  for (const id of ['t-disc', 't-wheel']) $(id).setAttribute('transform', `scale(${(rim / 100).toFixed(4)})`);
  $('t-turn').setAttribute('transform', `rotate(${turn.toFixed(2)})`);
}

function step(t) {
  const dt = Math.min(3, (t - last) / 16.7 || 1); last = t;
  const g = target(), ease = 1 - Math.pow(0.86, dt);
  now.outer += (g.outer - now.outer) * ease; now.rim += (g.rim - now.rim) * ease;
  if (driving) speed += (5 - speed) * 0.03 * dt; else speed *= Math.pow(0.965, dt);
  turn = (turn + speed * dt) % 360;
  draw();
  const settled = Math.abs(g.outer - now.outer) + Math.abs(g.rim - now.rim) < 0.05 && !driving && Math.abs(speed) < 0.02;
  frame = settled ? 0 : requestAnimationFrame(step);
}
function wake() {
  if (still.matches) { Object.assign(now, target()); return draw(); }
  if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); }
}

const within = (v, a, b) => +v >= a && +v <= b;
// Takes whatever has been typed so far; missing or impossible numbers keep the last good shape.
export function shapeTyre({ width, profile, rim }, label) {
  if (within(width, 125, 355)) goal.width = +width;
  if (within(profile, 25, 90)) goal.profile = +profile;
  if (within(rim, 12, 24)) goal.rim = +rim;
  for (const p of $('t-text').querySelectorAll('textPath')) p.textContent = label;
  wake();
}
export function nudge(push = 1.6) { if (!still.matches) { speed = Math.max(-9, Math.min(9, speed + push)); wake(); } }
export function drive(on) { driving = on && !still.matches; svg.classList.toggle('driving', driving); wake(); }
export const pointAt = (part) => { svg.dataset.part = part; };

Object.assign(now, target());
speed = still.matches ? 0 : 4.6; // rolls in when the page opens
draw(); wake();
