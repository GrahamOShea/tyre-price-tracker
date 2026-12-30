import { analyse, parseRating, parseSize, pickChecks } from './logic.js';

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

let settings, view = { size: '', rating: null, season: 'summer', open: {} }, live = {}, run = 0, data = null, checking = false;

async function ask(query) {
  const { data, error } = await query;
  if (error) throw error;
  return data;
}

async function loadSize(size) {
  const checks = await ask(sb.from('checks').select('*').eq('size', size).order('day', { ascending: false }).limit(200));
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

async function show(size) {
  const loaded = await loadSize(size);
  if (size !== view.size) return;
  data = loaded;
  drawShops();
  drawResults();
}

function drawShops() {
  if (!view.size) return;
  $('shops').replaceChildren(el('ul', {}, Object.entries(SHOPS).map(([id, name]) => {
    const c = data?.latest[id];
    const saved = c ? `${c.offers} prices from ${c.day === today() ? 'today' : dateText(c.day)}${c.note ? ` (${c.note})` : ''}` : 'no saved prices';
    return el('li', {}, el('b', {}, name), el('span', {}, live[id] ? `${live[id]}${c ? `; ${saved}` : ''}` : saved));
  })));
}

function tyreRow(t, qty, fit) {
  const more = el('div', { className: 'more' });
  const row = el('details', { className: 'tyre' },
    el('summary', {},
      el('span', { className: 'name' }, `${t.brand} ${t.model}`), el('span', { className: 'price' }, `${eur(t.price)} each`),
      el('span', { className: 'soft' }, `${t.load ?? ''}${t.speed ?? ''} at ${t.shop}`), el('span', { className: 'soft fit' }, `${eur((t.price + fit) * qty)} for ${qty} fitted`),
      t.odd ? el('span', { className: 'soft warn' }, `Much cheaper than the next shop (${eur(t.shops[1].price)}). Check the page before buying.`) : ''),
    more);
  row.addEventListener('toggle', async () => {
    if (!row.open || more.childElementCount) return;
    more.append(el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Shop'), el('th', {}, 'Each'), el('th', {}, `${qty} fitted`))),
      el('tbody', {}, t.shops.map((o) => el('tr', {}, el('td', {}, shopLink(o)), el('td', {}, eur(o.price)), el('td', {}, eur((o.price + fit) * qty)))))));
    const esc = (s) => s.replace(/[\\%_]/g, '\\$&');
    try {
      const past = await ask(sb.from('offers').select('day,price,shop').eq('size', t.size).ilike('brand', esc(t.brand)).ilike('model', esc(t.model))
        .eq('load', t.load).eq('speed', t.speed).order('day', { ascending: false }).limit(1000));
      const best = new Map();
      for (const p of past) if (!best.has(p.day) || +p.price < +best.get(p.day).price) best.set(p.day, p);
      more.append(el('h3', {}, 'Best price by date'), best.size < 2 ? el('p', { className: 'soft' }, 'Only checked on one day so far.')
        : el('table', {}, el('tbody', {}, [...best.values()].slice(0, 12).map((p) => el('tr', {}, el('td', {}, dateText(p.day)), el('td', {}, eur(+p.price)), el('td', {}, p.shop))))));
    } catch { more.append(el('p', { className: 'soft' }, 'Price history could not be loaded.')); }
  });
  return row;
}

function drawResults() {
  const out = $('results');
  if (!data) return out.replaceChildren();
  if (!data.offers.length) return out.replaceChildren(el('p', {}, checking ? 'Prices will appear here as each shop answers.' : Object.keys(live).length ? `No prices found for ${view.size}. See what each shop answered above.` : `No prices saved for ${view.size} yet. Press Check prices.`));
  const qty = +$('qty').value, fit = settings.fitting.perTyre;
  const a = analyse({ ...data, size: view.size, rating: view.rating, settings });
  const parts = [];

  parts.push(el('h2', {}, `${view.size}${a.zone.car ? `, ${a.zone.car}` : ''}`),
    el('p', { className: 'soft' }, a.zone.minLoad ? `Showing tyres rated ${a.zone.minLoad}${a.zone.minSpeed} or higher.` : 'Showing every load and speed rating. Add your minimum rating to leave out tyres that don\'t suit your car.'));

  for (const w of a.watched) {
    const best = w.shops[0];
    const moved = w.change === null ? '' : Math.abs(w.change) < 0.005 ? 'Same as the check before.' : `${w.change < 0 ? 'Down' : 'Up'} ${eur(Math.abs(w.change))} each since the check before.`;
    parts.push(el('section', { className: 'watch' }, el('h2', {}, `${w.brand} ${w.model}`),
      best ? [el('p', { className: 'big' }, `${eur((best.price + fit) * qty)} for ${qty} fitted`), el('p', {}, `${eur(best.price)} each at `, shopLink(best), '. ', el('span', { className: w.change < 0 ? 'down' : '' }, moved)),
        w.shops.length > 1 ? el('p', { className: 'soft' }, 'Also: ', w.shops.slice(1, 5).map((o, i) => [i ? ', ' : '', shopLink(o), ` ${eur(o.price)}`]).flat()) : '']
        : el('p', {}, 'No price found in the latest check.')));
  }

  parts.push(el('div', { className: 'seasons', role: 'group', 'aria-label': 'Season' }, Object.entries(SEASONS).map(([id, name]) =>
    el('button', { type: 'button', className: 'plain', 'aria-pressed': String(view.season === id), onclick: () => { view.season = id; view.open = {}; drawResults(); } }, name))));

  for (const [tier, name] of Object.entries(TIERS)) {
    const list = a.tyres.filter((t) => t.season === view.season && t.tier === tier), max = view.open[tier] ? list.length : 5;
    parts.push(el('h2', {}, name));
    if (!list.length) parts.push(el('p', { className: 'soft' }, 'None found.'));
    parts.push(el('div', {}, list.slice(0, max).map((t) => tyreRow(t, qty, fit))));
    if (list.length > max) parts.push(el('p', {}, el('button', { type: 'button', className: 'plain', onclick: () => { view.open[tier] = true; drawResults(); } }, `Show all ${list.length}`)));
  }

  if (a.drops.length) {
    parts.push(el('h2', {}, 'Price drops since the check before'), el('table', {}, el('thead', {}, el('tr', {}, el('th', {}, 'Tyre'), el('th', {}, 'Was'), el('th', {}, 'Now'))),
      el('tbody', {}, a.drops.map((o) => el('tr', {}, el('td', {}, `${o.brand} ${o.model} ${o.load}${o.speed}, `, shopLink(o)), el('td', {}, eur(o.was)), el('td', {}, el('b', { className: 'down' }, eur(o.price))))))));
  } else if (a.compared) parts.push(el('h2', {}, 'Price drops since the check before'), el('p', { className: 'soft' }, 'None of €3 or more.'));

  const notes = [`"Fitted" adds €${fit} a tyre, an estimate from ${settings.fitting.source}. It leaves out ${settings.fitting.notIncluded}.`, qty === 1 ? 'Delivery is not included. Some shops charge it on a single tyre, so check at checkout.' : `Delivery is assumed free for ${qty} tyres. Confirm it at checkout.`];
  if (a.unclear) notes.push(`${a.unclear} tyres are left out because no shop says which season they are for.`);
  if (a.extras) notes.push(`${a.extras} run-flat, ex-demo, remould or old-stock offers are left out.`);
  parts.push(el('h2', {}, 'About these prices'), notes.map((n) => el('p', { className: 'soft' }, n)),
    el('p', { className: 'soft' }, 'Oponeo blocks automated checks. ', el('a', { href: `https://www.oponeo.ie/tyres/${view.size.replace(/[/ ]+/g, '-').toLowerCase()}`, target: '_blank', rel: 'noopener noreferrer' }, 'Look at this size on their site'), '.'));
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
  if (lost || r?.check?.status === 'running') {
    r = { error: 'No answer. Try again in a few minutes.' };
    for (let i = 0; i < 26 && mine === run; i++) {
      await wait(6000);
      const c = await ask(sb.from('checks').select('*').match({ day: today(), size, source: id }).maybeSingle()).catch(() => null);
      if (c && c.status !== 'running') { r = { state: 'done', ...c }; break; }
    }
  }
  const status = r.check?.status ?? r.status;
  if (r.error) say(r.error);
  else if (r.state === 'closed') say('Only allows checks from about 4am to 8:45am');
  else if (r.state === 'resting') say(`Asked for a captcha, resting until ${clockText(r.until)}`);
  else if (r.state === 'limit') say('Daily limit of 12 sizes reached');
  else if (r.state === 'busy') say(`Busy, try again in ${Math.ceil(r.wait / 60)} min`);
  else if (status === 'blocked') say('Asked for a captcha today');
  else if (status === 'failed') say(`No prices found${r.note ?? r.check?.note ? ` (${r.note ?? r.check.note})` : ''}`);
  else say('');
}

async function search(size, rating, check) {
  const mine = ++run;
  Object.assign(view, { size, rating, open: {} });
  live = {}; data = null; checking = check;
  $('size').value = size;
  $('rating').value = rating ? `${rating.minLoad}${rating.minSpeed}` : '';
  $('search-error').textContent = '';
  $('results').replaceChildren(el('p', { className: 'soft' }, 'Loading saved prices…'));
  $('go').disabled = check;
  try {
    const first = show(size);
    if (check) {
      const min = rating ? `${rating.minLoad}${rating.minSpeed}` : '';
      await Promise.all(Object.keys(SHOPS).map(async (id) => { await checkShop(id, size, min, mine); if (mine === run) await show(size); }));
      if (mine === run) { checking = false; drawResults(); await drawRecent(); }
    }
    await first;
  } catch { if (mine === run) $('search-error').textContent = 'Prices could not be loaded. Check your connection and try again.'; }
  finally { if (mine === run) { checking = false; $('go').disabled = false; } }
}

async function drawRecent() {
  const rows = await ask(sb.from('checks').select('size').gt('offers', 0).order('day', { ascending: false }).limit(200));
  const sizes = [...new Set([...settings.sizes.map((s) => s.size), ...rows.map((r) => r.size)])].slice(0, 10);
  $('recent').replaceChildren(...sizes.map((s) => el('button', { type: 'button', className: 'plain', onclick: () => search(s, null, false) }, s)));
}

// The choice is remembered on this device.
$('qty').addEventListener('change', () => { localStorage.setItem('tyre-qty', $('qty').value); if (settings) drawResults(); });

$('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const z = parseSize($('size').value), text = $('rating').value.trim() || z?.min || '', rating = text ? parseRating(text) : null;
  if (!z) return ($('search-error').textContent = 'Enter a size like 205/55 R16. It is printed on the side of the tyre.');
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

let shownFor;
async function enter(session) {
  const id = session?.user?.id ?? null;
  if (id === shownFor) return;
  shownFor = id;
  run++; data = null; live = {}; view.size = '';
  $('results').replaceChildren(); $('shops').replaceChildren(); $('recent').replaceChildren();
  $('signin').hidden = !!id; $('signout').hidden = !id; $('tool').hidden = true; $('notice').hidden = true;
  if (!id) return;
  try {
    const member = await ask(sb.from('members').select('user_id').maybeSingle());
    if (!member) { $('notice').textContent = 'You are signed in, but this account has not been given access yet.'; $('notice').hidden = false; return; }
    settings = (await ask(sb.from('settings').select('data').single())).data;
    const saved = localStorage.getItem('tyre-qty');
    $('qty').value = /^[1-4]$/.test(saved) ? saved : String(settings.quantity);
    $('tool').hidden = false;
    await drawRecent();
    if (settings.sizes[0]) await search(settings.sizes[0].size, null, false);
  } catch { shownFor = undefined; $('notice').textContent = 'Could not load your account. Refresh the page to try again.'; $('notice').hidden = false; }
}
// Database calls must not run inside this callback, so they are started just after it.
sb.auth.onAuthStateChange((_event, session) => { setTimeout(() => enter(session), 0); });
