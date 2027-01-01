import { analyse, isWatched, parseRating, parseSize, pickChecks, boxChars, boxText, editSize } from './logic.js';
import { drive, nudge, pointAt, shapeTyre } from './tyre.js';

const sb = window.supabase.createClient('https://cyeftspxjxxiahpmswnk.supabase.co', 'sb_publishable_Gqn7bEaMyHyYmOVYeoT1Qg_sf5QVvIg');
const SHOPS = { 'tyres.ie': 'Tyres.ie', grip500: 'Grip500', tyreleader: 'Tyreleader', 'tyre-guru': 'Tyre-guru' };
const TIERS = { premium: 'Premium', mid: 'Mid-range', budget: 'Budget' };
const SEASONS = { summer: 'Summer', 'all-season': 'All-season', winter: 'Winter' };
const $ = (id) => document.getElementById(id);
const eur = (n) => new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' }).format(n);
const dateText = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric' });
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Dublin' }).format(new Date());
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Builds elements with text only, so nothing a shop writes can run as code here.
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...kids.flat().filter((x) => x !== null && x !== undefined && x !== ''));
  return e;
}
const shopLink = (o) => el('a', { href: /^https:\/\//.test(o.url) ? o.url : '#', target: '_blank', rel: 'noopener noreferrer' }, o.shop);

const calm = matchMedia('(prefers-reduced-motion: reduce)');
// Cross-fades a change to the page where the browser can; otherwise it just happens.
function change(fn) {
  if (!document.startViewTransition || calm.matches) return fn();
  const t = document.startViewTransition(fn);
  t.ready.catch(() => {}); t.finished.catch(() => {});
}
// Runs a price up or down to its new value. The timer guarantees the right figure even in a background tab.
const lastShown = new Map();
function rollPrice(node, key, to) {
  const from = lastShown.get(key) ?? to * 0.6;
  lastShown.set(key, to);
  node.textContent = eur(to);
  if (calm.matches || document.hidden || Math.abs(from - to) < 0.005) return;
  const begin = performance.now(), length = 650;
  let over = false;
  const tick = (t) => { if (over) return; const p = Math.min(1, Math.max(0, (t - begin) / length)); node.textContent = eur(from + (to - from) * (1 - (1 - p) ** 4)); if (p < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  setTimeout(() => { over = true; node.textContent = eur(to); }, length + 50);
}
const busy = (on) => { $('go').disabled = on; $('go').textContent = on ? 'Checking…' : 'Check prices'; drive(on); };
const getQty = () => +document.querySelector('#qty input:checked').value;

// The fitting tick box is made once and moved into each new drawing of the results.
const fitInput = el('input', { type: 'checkbox', checked: true }), fitText = el('span');
const fitBox = el('label', { className: 'fitting' }, fitInput, fitText);
// "4 fitted" with fitting, "4 tyres" without.
const countText = (qty, fit) => fit ? `${qty} fitted` : qty === 1 ? '1 tyre' : `${qty} tyres`;

const CHECK_COLS = 'id,day,size,source,status,offers,note';
const SITE = 'https://grahamoshea.github.io/tyre-price-tracker/app/';

let settings, sizes = [], view = { size: '', rating: null, season: 'summer', open: {} }, live = {}, run = 0, data = null, checking = false;

async function ask(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

async function loadSize(size) {
  const checks = await ask(sb.from('checks').select(CHECK_COLS).eq('size', size).order('day', { ascending: false }).limit(200));
  const picked = pickChecks(checks);
  const ids = [...Object.values(picked.latest), ...Object.values(picked.before)].map((c) => c.id);
  const offers = [];
  // The database returns at most 1,000 rows at a time.
  for (let last = 0; ids.length;) {
    const part = await ask(sb.from('offers').select('*').in('check_id', ids).gt('id', last).order('id').limit(1000));
    offers.push(...part);
    if (part.length < 1000) break;
    last = part.at(-1).id;
  }
  return { ...picked, offers };
}

let introduced = '';
async function show(size) {
  const loaded = await loadSize(size);
  if (size !== view.size) return;
  data = loaded;
  drawShops();
  drawResults();
}

const own = () => sizes.find((s) => s.size === view.size);

async function loadSizes() {
  sizes = await ask(sb.from('user_sizes').select('size,car,min_load,min_speed,watch').order('added_on').order('size'));
  $('recent').replaceChildren(...sizes.map((s) => el('button', { type: 'button', className: 'plain', onclick: () => search(s.size, null, false) }, s.car ? `${s.size}, ${s.car}` : s.size)));
}

async function saveOwn(change) {
  try {
    await ask(sb.from('user_sizes').update(change).eq('size', view.size));
    await loadSizes();
    drawResults();
  } catch { $('search-error').textContent = 'That could not be saved. Try again.'; }
}

function editPanel() {
  const mine = own();
  if (!mine) return '';
  const car = el('input', { value: mine.car, maxLength: 60, placeholder: 'Nissan Qashqai' }), min = el('input', { value: mine.min_load ? `${mine.min_load}${mine.min_speed}` : '', placeholder: '91V' });
  const error = el('p', { className: 'error', role: 'alert' });
  const form = el('form', {}, el('label', {}, 'Car ', car), el('label', {}, 'Minimum rating ', min), el('button', { className: 'plain' }, 'Save'),
    el('button', { type: 'button', className: 'plain', onclick: async () => {
      if (!confirm(`Remove ${mine.size} from your list? You will lose its price history.`)) return;
      try { await ask(sb.from('user_sizes').delete().eq('size', mine.size)); await start(); } catch { error.textContent = 'That could not be removed. Try again.'; }
    } }, 'Remove from my list'), error);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const r = min.value.trim() ? parseRating(min.value) : null;
    if (min.value.trim() && !r) return (error.textContent = 'Enter a rating like 91V, or leave it empty.');
    view.rating = null; $('rating').value = '';
    saveOwn({ car: car.value.trim(), min_load: r?.minLoad ?? null, min_speed: r?.minSpeed ?? null });
  });
  return el('details', { className: 'edit' }, el('summary', {}, 'Edit this size'), form);
}

function drawShops() {
  if (!view.size) return;
  $('shops').replaceChildren(el('ul', {}, Object.entries(SHOPS).map(([id, name]) => {
    const c = data?.latest[id];
    const saved = c ? `${c.offers} prices from ${c.day === today() ? 'today' : dateText(c.day)}${c.note ? ` (${c.note})` : ''}` : 'no saved prices';
    return el('li', { className: live[id]?.startsWith('Checking') ? 'busy' : c ? 'has' : '' }, el('b', {}, name), el('span', {}, live[id] ? `${live[id]}${c ? `; ${saved}` : ''}` : saved));
  })));
}

const GRADES = ['A', 'B', 'C', 'D', 'E'];
// Small moving pictures for the label, as [shape, attributes]. The movement itself is in app.css.
const HOSE = 'M29 20h3.5a3 3 0 0 1 3 3v11.5a3.75 3.75 0 0 0 7.5 0V17.5l-6-6';
const ICONS = {
  fuel: [['rect', { class: 'body', x: 8, y: 6, width: 21, height: 36, rx: 3 }], ['rect', { class: 'body', x: 5, y: 41, width: 27, height: 4, rx: 1.5 }],
    ['rect', { class: 'glass', x: 12, y: 10, width: 13, height: 15, rx: 1.5 }], ['rect', { class: 'level', x: 12, y: 10, width: 13, height: 15, rx: 1.5 }],
    ['path', { class: 'leaf', d: 'M13.5 37c-1-5.5 3-8 10.5-7.5 .5 6.5-3 10-8 8.5l4-4.5-5.5 5z' }], ['path', { class: 'hose', d: HOSE }], ['path', { class: 'flow', d: HOSE }]],
  rain: [['ellipse', { class: 'ripple', cx: 17, cy: 44, rx: 7, ry: 1.6 }], ['ellipse', { class: 'ripple', cx: 32, cy: 44, rx: 7, ry: 1.6 }],
    ...[13, 20, 27, 34].map((x) => ['path', { class: 'drop', d: `M${x + 1.5} 27l-1.5 5` }]),
    ['path', { class: 'cloud', d: 'M13 28a8.5 8.5 0 0 1 .3-17A11.5 11.5 0 0 1 35 13.2 7.5 7.5 0 0 1 35.5 28z' }]],
  speaker: [['path', { class: 'horn', d: 'M6.5 18H13l10-8.5v29L13 30H6.5A1.5 1.5 0 0 1 5 28.5v-9A1.5 1.5 0 0 1 6.5 18z' }],
    ...['M28 18.5a7.5 7.5 0 0 1 0 11', 'M32.5 13.5a14.5 14.5 0 0 1 0 21', 'M37 8.5a21.5 21.5 0 0 1 0 31'].map((d) => ['path', { class: 'wave', d }])],
};
// How many sound waves the speaker sends out.
const loudness = (dB) => dB <= 69 ? 1 : dB <= 71 ? 2 : 3;
function icon(name, grade) {
  const make = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
  const svg = make('svg', { class: `icon ${name}`, viewBox: '0 0 48 48', 'data-grade': grade });
  svg.append(...ICONS[name].map(([tag, attrs]) => make(tag, attrs)));
  return svg;
}
function euLabel(l) {
  if (!l) return el('p', { className: 'soft' }, 'No shop has shown the EU label for this tyre yet. A new check may find it.');
  const scale = (name, grade, pic) => el('div', { className: 'grade', role: 'img', title: name, 'aria-label': `${name}: ${grade}, on a scale from A, the best, to E` }, icon(pic, grade),
    el('div', { className: 'bars' }, GRADES.map((g) => el('i', { className: `g${g}${g === grade ? ' on' : ''}` }, g))));
  return el('section', { className: 'eu' }, el('h3', {}, 'EU tyre label'),
    el('div', { className: 'eu-row' }, scale('Fuel efficiency', l.fuel, 'fuel'), scale('Wet grip', l.wet, 'rain'),
      el('div', { className: 'grade', role: 'img', title: 'Outside noise', 'aria-label': `Outside noise: ${l.noise} decibels${l.noiseClass ? `, class ${l.noiseClass}, where A is the quietest and C the loudest` : ''}` }, icon('speaker', loudness(l.noise)), el('div', {},
        el('div', { className: 'noise' }, el('span', { className: 'figure' }, String(l.noise)), ' dB'),
        l.noiseClass ? el('div', { className: 'waves' }, ['A', 'B', 'C'].map((c) => el('i', { className: c === l.noiseClass ? 'on' : '' }, c))) : ''))),
    el('p', { className: 'soft' }, l.varies ? `Pump: fuel efficiency. Cloud: wet grip. Speaker: outside noise. A is best. Versions of this tyre are rated differently. This is the one at ${l.shop}, so check the label on the shop's page before you buy.` : 'Pump: fuel efficiency. Cloud: wet grip. Speaker: outside noise. A is best. For noise, fewer decibels is quieter.'));
}

function tyreRow(t, qty, fit, i, wasOpen) {
  const more = el('div', { className: 'more' });
  const row = el('details', { className: 'tyre' },
    el('summary', {},
      el('span', { className: 'name' }, `${t.brand} ${t.model}`), el('span', { className: 'price' }, `${eur(t.price)} each`),
      el('span', { className: 'soft' }, `${t.load ?? ''}${t.speed ?? ''} at ${t.shop}`), el('span', { className: 'soft fit' }, `${eur((t.price + fit) * qty)} for ${countText(qty, fit)}`),
      t.odd ? el('span', { className: 'soft warn' }, `Much cheaper than the next shop (${eur(t.shops[1].price)}). Check the page before buying.`) : ''),
    more);
  row.style.setProperty('--i', Math.min(i, 9));
  row.dataset.key = [t.brand, t.model, t.load, t.speed].join('|');
  const fill = async () => {
    if (!row.open || more.childElementCount) return;
    more.append(euLabel(t.label), el('h3', {}, 'Where to buy'), el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Shop'), el('th', {}, 'Each'), el('th', {}, fit ? `${qty} fitted` : `For ${qty}`))),
      el('tbody', {}, t.shops.map((o) => el('tr', {}, el('td', {}, shopLink(o)), el('td', {}, eur(o.price)), el('td', {}, eur((o.price + fit) * qty)))))));
    const esc = (s) => s.replace(/[\\%_]/g, '\\$&');
    try {
      const key = row.dataset.key, seen = (data.past ??= new Map());
      if (!seen.has(key)) seen.set(key, ask(sb.from('offers').select('day,price,shop').eq('size', t.size).ilike('brand', esc(t.brand)).ilike('model', esc(t.model))
        .eq('load', t.load).eq('speed', t.speed).order('day', { ascending: false }).limit(1000)).catch((e) => { seen.delete(key); throw e; }));
      const past = await seen.get(key);
      const best = new Map();
      for (const p of past) if (!best.has(p.day) || +p.price < +best.get(p.day).price) best.set(p.day, p);
      more.append(el('h3', {}, 'Best price by date'), best.size < 2 ? el('p', { className: 'soft' }, 'Only checked on one day so far.')
        : el('table', {}, el('tbody', {}, [...best.values()].slice(0, 12).map((p) => el('tr', {}, el('td', {}, dateText(p.day)), el('td', {}, eur(+p.price)), el('td', {}, p.shop))))));
    } catch { more.append(el('p', { className: 'soft' }, 'Price history could not be loaded.')); }
    const mine = own(), on = mine?.watch.some((w) => isWatched(w, t));
    if (mine) more.append(el('p', {}, el('button', { type: 'button', className: 'plain', onclick: () => saveOwn({ watch: on ? mine.watch.filter((w) => !isWatched(w, t)) : [...mine.watch, { brand: t.brand, model: t.model, ean: t.shops.find((o) => o.ean)?.ean ?? '' }].slice(-5) }) }, on ? 'Stop following this tyre' : 'Follow this tyre')));
  };
  row.addEventListener('toggle', fill);
  if (wasOpen) { row.open = true; fill(); }
  return row;
}

function drawResults() {
  const out = $('results');
  if (!data) return out.replaceChildren();
  if (!data.offers.length) return out.replaceChildren(el('p', {}, checking ? 'Prices will appear here as each shop answers.' : Object.keys(live).length ? `No prices found for ${view.size}. See what each shop answered above.` : `No prices saved for ${view.size} yet. Press Check prices.`));
  const fresh = introduced !== view.size + view.season;
  introduced = view.size + view.season;
  const qty = getQty(), fit = fitInput.checked ? settings.fitting.perTyre : 0;
  const wasOpen = new Set([...out.querySelectorAll('.tyre[open]')].map((r) => r.dataset.key));
  fitText.textContent = `Include fitting near Cork (about €${settings.fitting.perTyre} a tyre)`;
  const a = analyse({ ...data, mine: own(), rating: view.rating, settings });
  const parts = [];

  parts.push(el('h2', { className: 'title' }, `${view.size}${a.zone.car ? `, ${a.zone.car}` : ''}`),
    el('p', { className: 'soft' }, a.zone.minLoad ? `Showing tyres rated ${a.zone.minLoad}${a.zone.minSpeed} or higher.` : 'Showing every load and speed rating. Add your minimum rating to leave out tyres that don\'t suit your car.'), editPanel(), fitBox);

  for (const w of a.watched) {
    const best = w.shops[0], total = el('span', { className: 'figure' });
    if (best) rollPrice(total, `${view.size}|${w.brand}|${w.model}`, (best.price + fit) * qty);
    const moved = w.change === null ? '' : Math.abs(w.change) < 0.005 ? 'Same as the check before.' : `${w.change < 0 ? 'Down' : 'Up'} ${eur(Math.abs(w.change))} each since the check before.`;
    parts.push(el('section', { className: 'watch' }, el('h2', {}, `${w.brand} ${w.model}`),
      best ? [el('p', { className: 'big' }, total, ` for ${countText(qty, fit)}`), el('p', {}, `${eur(best.price)} each at `, shopLink(best), '. ', el('span', { className: w.change < 0 ? 'down' : '' }, moved)),
        w.shops.length > 1 ? el('p', { className: 'soft' }, 'Also: ', w.shops.slice(1, 5).map((o, i) => [i ? ', ' : '', shopLink(o), ` ${eur(o.price)}`]).flat()) : '', w.label ? euLabel(w.label) : '']
        : el('p', {}, 'No price found that meets your rating in the latest check.')));
  }

  parts.push(el('div', { className: 'seasons', role: 'group', 'aria-label': 'Season' }, Object.entries(SEASONS).map(([id, name]) =>
    el('button', { type: 'button', className: 'plain', 'aria-pressed': String(view.season === id), onclick: () => change(() => { view.season = id; view.open = {}; drawResults(); out.querySelector('.seasons [aria-pressed="true"]')?.focus({ preventScroll: true }); }) }, view.season === id ? el('i', { className: 'pill' }) : '', el('span', {}, name)))));

  const tiers = el('div', { className: 'tiers' });
  parts.push(tiers);
  for (const [tier, name] of Object.entries(TIERS)) {
    const list = a.tyres.filter((t) => t.season === view.season && t.tier === tier), max = view.open[tier] ? list.length : 5;
    const col = el('section', { className: `tier ${tier}` }, el('h2', {}, name));
    tiers.append(col);
    if (!list.length) col.append(el('p', { className: 'soft' }, 'None found.'));
    col.append(...list.slice(0, max).map((t, i) => tyreRow(t, qty, fit, i, wasOpen.has([t.brand, t.model, t.load, t.speed].join('|')))));
    if (list.length > max) col.append(el('p', {}, el('button', { type: 'button', className: 'plain', onclick: () => { view.open[tier] = true; drawResults(); } }, `Show all ${list.length}`)));
  }

  if (a.drops.length) {
    parts.push(el('h2', {}, 'Price drops since the check before'), el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Tyre'), el('th', {}, 'Was'), el('th', {}, 'Now'))),
      el('tbody', {}, a.drops.map((o) => el('tr', {}, el('td', {}, `${o.brand} ${o.model} ${o.load}${o.speed}, `, shopLink(o)), el('td', {}, eur(o.was)), el('td', {}, el('b', { className: 'down' }, eur(o.price))))))));
  } else if (a.compared) parts.push(el('h2', {}, 'Price drops since the check before'), el('p', { className: 'soft' }, 'None of €3 or more.'));

  const notes = [!fit ? 'Prices are for the tyres only. Fitting is not included.' : `"Fitted" adds €${fit} a tyre, an estimate from ${settings.fitting.source}. It leaves out ${settings.fitting.notIncluded}.`, qty === 1 ? 'Delivery is not included. Some shops charge it on a single tyre, so check at checkout.' : `Delivery is assumed free for ${qty} tyres. Confirm it at checkout.`];
  if (a.unclear) notes.push(`${a.unclear} tyres are left out because no shop says which season they are for.`);
  if (a.extras) notes.push(`${a.extras} run-flat, ex-demo, remould or old-stock offers are left out.`);
  parts.push(el('h2', {}, 'About these prices'), notes.map((n) => el('p', { className: 'soft' }, n)),
    el('p', { className: 'soft' }, 'Oponeo blocks automated checks. ', el('a', { href: `https://www.oponeo.ie/tyres/${view.size.replace(/[/ ]+/g, '-').toLowerCase()}`, target: '_blank', rel: 'noopener noreferrer' }, 'Look at this size on their site'), '.'));
  out.classList.toggle('fresh', fresh);
  out.replaceChildren(...parts.flat());
}

const clockText = (iso) => new Date(iso).toLocaleTimeString('en-IE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Dublin' });

async function checkShop(id, size, min, mine) {
  const say = (t) => { if (mine === run) { t ? (live[id] = t) : delete live[id]; drawShops(); } };
  say(id === 'tyres.ie' ? 'Checking, up to 2 minutes' : 'Checking');
  let r, lost = false;
  try {
    const { data: d, error } = await sb.functions.invoke('check', { body: { shop: id, size, min } });
    if (error?.context?.json) r = await error.context.json().catch(() => ({}));
    else if (error) lost = true;
    else r = d;
  } catch { lost = true; }
  // Another tab may be checking, or the phone may have dropped the connection: the check carries on, so wait for it.
  if (lost || r?.status === 'running') {
    r = { error: 'No answer. Try again in a few minutes.' };
    for (let i = 0; i < 26 && mine === run; i++) {
      await wait(6000);
      const c = await ask(sb.from('checks').select(CHECK_COLS).match({ day: today(), size, source: id }).maybeSingle()).catch(() => null);
      if (c && c.status !== 'running') { r = { state: 'done', ...c }; break; }
    }
  }
  const status = r.status;
  if (r.error) say(r.error);
  else if (r.state === 'closed') say('Only allows checks from about 4am to 8:45am');
  else if (r.state === 'resting') say(`Asked for a captcha, resting until ${clockText(r.until)}`);
  else if (r.state === 'limit') say('Daily limit of 12 sizes reached, shared by everyone on this site');
  else if (r.state === 'busy') say(`Busy, try again in ${Math.ceil(r.wait / 60)} min`);
  else if (status === 'blocked') say('Asked for a captcha today');
  else if (status === 'failed') say(`No prices found${r.note ? ` (${r.note})` : ''}`);
  else say('');
}

async function search(size, rating, check) {
  const mine = ++run;
  Object.assign(view, { size, rating, open: {} });
  live = {}; data = null; checking = check;
  setSize(size); nudge(3);
  $('rating').value = rating ? `${rating.minLoad}${rating.minSpeed}` : '';
  $('search-error').textContent = '';
  $('results').replaceChildren(el('p', { className: 'soft' }, 'Loading saved prices…'));
  busy(check);
  try {
    const first = show(size);
    if (check) {
      const min = rating ? `${rating.minLoad}${rating.minSpeed}` : '';
      await Promise.all(Object.keys(SHOPS).map(async (id) => { await checkShop(id, size, min, mine); if (mine === run) { if (!own()) await loadSizes(); await show(size); } }));
      if (mine === run) { checking = false; await loadSizes(); drawResults(); }
    }
    await first;
  } catch { if (mine === run) $('search-error').textContent = 'Prices could not be loaded. Check your connection and try again.'; }
  finally { if (mine === run) { checking = false; busy(false); } }
}

// ---- the size box ----
const EXAMPLE = [...'2055516'];
let digits = Array(7).fill(''), ghost = EXAMPLE, boxed = '';
// The input's own text is invisible; this layer draws it, with anything still to be typed shown faintly.
function drawBox(adding = false) {
  $('size').value = boxed = boxText(digits, adding);
  $('shape').replaceChildren(...boxChars(digits, boxed, ghost).map((x) => el('span', { className: x.ghost ? 'ghost' : '' }, x.c)));
}
// Centres each label under its own part of the size, whatever the text size or font.
function placeLabels() {
  const chars = $('shape').children, left = $('shape').getBoundingClientRect().left;
  for (const [part, first, last] of [['width', 0, 2], ['profile', 6, 7], ['rim', 11, 13]]) {
    const label = $('parts').querySelector(`[data-is="${part}"]`);
    const middle = (chars[first].getBoundingClientRect().left + chars[last].getBoundingClientRect().right) / 2 - left;
    label.style.left = `${Math.max(0, middle - label.offsetWidth / 2)}px`;
  }
}
new ResizeObserver(placeLabels).observe($('shape'));
function setSize(size) {
  const z = /^(\d{3})\/(\d{2}) R(\d{2})$/.exec(size);
  digits = z ? [...(z[1] + z[2] + z[3])] : Array(7).fill('');
  ghost = z ? digits : EXAMPLE;
  drawBox();
  if (z) shapeTyre({ width: z[1], profile: z[2], rim: z[3] }, size);
}
const showPart = (part) => { $('parts').dataset.part = part; pointAt(digits.every(Boolean) ? '' : part); }; // a finished size shows the wheel as it is
function partAtCaret() {
  const at = $('size').selectionStart;
  showPart(at < 4 ? 'width' : at < 9 ? 'profile' : 'rim');
}
$('size').addEventListener('input', (e) => {
  const box = $('size'), had = digits.filter(Boolean).length;
  const r = editSize(digits, boxed, box.value, box.selectionStart, e.inputType === 'deleteContentForward');
  digits = r.digits;
  $('search-error').textContent = '';
  if (r.min) $('rating').value = r.min; // "205/55 R16 91V" pasted in one go
  if (digits.every(Boolean)) ghost = digits;
  drawBox(r.adding);
  box.setSelectionRange(r.caret, r.caret);
  const [width, profile, rim] = [digits.slice(0, 3), digits.slice(3, 5), digits.slice(5)].map((p) => (p.every(Boolean) ? p.join('') : ''));
  const seen = digits.map((x, i) => x || ghost[i]).join('');
  shapeTyre({ width, profile, rim }, `${seen.slice(0, 3)}/${seen.slice(3, 5)} R${seen.slice(5)}`);
  nudge(digits.filter(Boolean).length < had ? -1.3 : 1.3);
  partAtCaret();
});
drawBox();
for (const type of ['focus', 'click', 'keyup']) $('size').addEventListener(type, partAtCaret);
$('size').addEventListener('blur', () => showPart(''));
$('rating').addEventListener('input', () => { const b = $('rating'), at = b.selectionStart; b.value = b.value.toUpperCase(); b.setSelectionRange(at, at); });

// The choice is remembered on this device.
fitInput.addEventListener('change', () => { localStorage.setItem('tyre-fitting', fitInput.checked ? 'yes' : 'no'); drawResults(); fitInput.focus({ preventScroll: true }); });
$('qty').addEventListener('change', () => { localStorage.setItem('tyre-qty', getQty()); if (settings) drawResults(); });

$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const z = parseSize($('size').value), text = $('rating').value.trim() || z?.min || '', rating = text ? parseRating(text) : null;
  if (!z) return ($('search-error').textContent = 'Enter the full size, like 205/55 R16. It is printed on the side of the tyre.');
  if (text && !rating) return ($('search-error').textContent = 'Enter a rating like 91V, or leave it empty.');
  search(z.size, rating, true);
});

$('signin').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('signin-error').textContent = '';
  const { error } = await sb.auth.signInWithPassword({ email: $('email').value.trim(), password: $('password').value });
  $('password').value = '';
  if (error) $('signin-error').textContent = error.status === 400 ? 'That email and password don\'t match.' : 'Could not sign in. Try again in a moment.';
});
$('signout').addEventListener('click', () => sb.auth.signOut({ scope: 'local' }));

// ---- invite and reset links ----
const link = /^#(join|reset)=([0-9a-f]{64})$/.exec(location.hash);
window.addEventListener('hashchange', () => location.reload());

async function call(body) {
  const { data, error } = await sb.functions.invoke('check', { body });
  if (!error) return data;
  const said = await error.context?.json?.().catch(() => null);
  throw new Error(said?.error ?? 'No answer from the site. Check your connection and try again.');
}

$('join').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = e.submitter ?? $('join').querySelector('button'), password = $('join-password').value;
  $('join-error').textContent = ''; button.disabled = true;
  try {
    const { email } = await call({ action: 'join', code: link[2], email: $('join-email').value, password });
    $('join-password').value = '';
    history.replaceState(null, '', location.pathname);
    linkOpen = false; shownFor = undefined;
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) await enter(null);
  } catch (err) { $('join-error').textContent = err.message; }
  finally { button.disabled = false; }
});

// ---- authenticator codes ----
let factorId;
async function askForCode(enrolled) {
  $('code-error').textContent = ''; $('otp').value = '';
  const { data: f, error } = await sb.auth.mfa.listFactors();
  if (error) throw error;
  if (enrolled) factorId = f.totp[0].id;
  else {
    // Clears a set-up that was started but never finished.
    for (const old of f.all.filter((x) => x.status !== 'verified')) await sb.auth.mfa.unenroll({ factorId: old.id });
    const { data, error: failed } = await sb.auth.mfa.enroll({ factorType: 'totp', issuer: 'Tyre prices', friendlyName: 'Phone' });
    if (failed) throw failed;
    factorId = data.id;
    $('qr').src = data.totp.qr_code;
    $('secret').textContent = data.totp.secret;
  }
  $('code-title').textContent = enrolled ? 'Enter your code' : 'Set up your authenticator app';
  $('enroll').hidden = enrolled;
  $('code').hidden = false; nudge(4);
  if (enrolled) $('otp').focus();
}

$('code').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = $('code').querySelector('button');
  $('code-error').textContent = ''; button.disabled = true;
  const { error } = await sb.auth.mfa.challengeAndVerify({ factorId, code: $('otp').value.replace(/\s/g, '') });
  button.disabled = false;
  if (error) { $('otp').value = ''; $('code-error').textContent = error.status === 429 ? 'Too many tries. Wait a minute, then try again.' : 'That code didn\'t work. Try the next one your app shows.'; }
  else { $('qr').removeAttribute('src'); $('secret').textContent = ''; const { data } = await sb.auth.getSession(); await enter(data.session); }
});

// ---- people with access (owner only) ----
async function drawPeople() {
  $('people-error').textContent = '';
  const act = (label, question, body) => el('button', { type: 'button', className: 'plain', onclick: async () => {
    if (question && !confirm(question)) return;
    try { const r = await call(body); if (r.code) showLink(r, !!body.user_id); await drawPeople(); } catch (err) { $('people-error').textContent = err.message; }
  } }, label);
  try {
    const { me, members, invites } = await call({ action: 'people' });
    $('people-list').replaceChildren(
      ...members.map((m) => el('div', { className: 'person' }, el('span', {}, m.user_id === me ? `${m.label || 'You'} (you)` : m.label),
        ...(m.user_id === me ? [] : [act('Reset sign-in', `Create a link for ${m.label} to choose a new password and set up their authenticator app again?`, { action: 'invite', user_id: m.user_id }),
          act('Remove', `Remove ${m.label}? Their account and saved list will be deleted. This can't be undone.`, { action: 'remove', user_id: m.user_id })]))),
      ...invites.map((i) => el('div', { className: 'person' }, el('span', { className: 'soft' }, `${i.label}: ${i.for_user ? 'reset' : 'invite'} link not used yet, expires ${dateText(i.expires_at.slice(0, 10))}`),
        act('Cancel link', '', { action: 'cancel', id: i.id }))));
  } catch (err) { $('people-error').textContent = err.message; }
}

function showLink({ code, label }, reset) {
  const box = el('input', { readOnly: true, value: `${SITE}#${reset ? 'reset' : 'join'}=${code}`, onfocus: (e) => e.target.select() });
  const copy = el('button', { type: 'button', className: 'plain', onclick: async () => { try { await navigator.clipboard.writeText(box.value); copy.textContent = 'Copied'; } catch { box.focus(); } } }, 'Copy link');
  $('invite-link').replaceChildren(el('label', {}, `Send this link to ${label}. It works once, for 7 days, and is only shown now. `, box), copy);
}

$('people').addEventListener('toggle', () => { if ($('people').open) drawPeople(); });
$('invite').addEventListener('submit', async (e) => {
  e.preventDefault();
  try { showLink(await call({ action: 'invite', label: $('invite-name').value }), false); $('invite-name').value = ''; await drawPeople(); }
  catch (err) { $('people-error').textContent = err.message; }
});

// ---- choosing the screen ----
async function start() {
  run++; data = null; live = {}; view.size = '';
  $('results').replaceChildren(); $('shops').replaceChildren(); setSize(''); introduced = ''; $('rating').value = ''; busy(false);
  await loadSizes();
  if (sizes[0]) await search(sizes[0].size, null, false);
  else $('results').replaceChildren(el('p', {}, 'Your list is empty. Enter a tyre size and press Check prices to start it. Only you can see your list on this site.'));
}

let shownFor, linkOpen = !!link;
async function enter(session) {
  if (linkOpen) {
    const reset = link[1] === 'reset';
    $('join-title').textContent = reset ? 'Choose a new password' : 'Create your account';
    $('join-help').textContent = reset ? 'You will then set up your authenticator app again.' : 'You will then link an authenticator app on your phone.';
    $('join-email-row').hidden = reset; $('join-email').required = !reset;
    $('join').hidden = false;
    return;
  }
  const id = session?.user?.id ?? null;
  const aal = id ? (await sb.auth.mfa.getAuthenticatorAssuranceLevel()).data : null;
  const key = `${id}|${aal?.currentLevel}`;
  if (key === shownFor) return;
  shownFor = key;
  run++; data = null; live = {}; sizes = []; settings = undefined; view.size = '';
  for (const x of ['results', 'shops', 'recent', 'people-list', 'invite-link']) $(x).replaceChildren();
  introduced = ''; lastShown.clear(); drive(false);
  for (const x of ['join', 'code', 'search', 'tool', 'notice', 'people']) $(x).hidden = true;
  $('people').open = false;
  $('signin').hidden = !!id; $('signout').hidden = !id;
  if (!id) return;
  try {
    const member = await ask(sb.from('members').select('role').maybeSingle());
    if (!member) { $('notice').textContent = 'You are signed in, but this account does not have access.'; $('notice').hidden = false; return; }
    if (aal?.currentLevel !== 'aal2') return await askForCode(aal?.nextLevel === 'aal2');
    settings = (await ask(sb.from('settings').select('data').single())).data;
    fitInput.checked = localStorage.getItem('tyre-fitting') !== 'no';
    const saved = localStorage.getItem('tyre-qty');
    document.querySelector(`#qty input[value="${/^[1-4]$/.test(saved) ? saved : settings.quantity}"]`).checked = true;
    $('people').hidden = member.role !== 'owner';
    $('search').hidden = false; $('tool').hidden = false; nudge(5);
    await start();
  } catch { shownFor = undefined; $('notice').textContent = 'Could not load your account. Refresh the page to try again.'; $('notice').hidden = false; }
}
// Account calls must not run inside this callback, so they are started just after it.
sb.auth.onAuthStateChange((_event, session) => { setTimeout(() => enter(session), 0); });
