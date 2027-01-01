// Turns saved offers into the lists shown on the page. No network or page access here.
const SPEEDS = ['L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T', 'U', 'H', 'V', 'W', 'Y'];
export const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const tyreKey = (o) => [norm(o.brand), norm(o.model), o.load + o.speed].join('|');
const offerKey = (o) => [o.shop, tyreKey(o), o.ean || norm(o.spec)].join('|');

export function parseSize(s) {
  const m = /(\d{3})\s*[/ -]\s*(\d{2,3})\s*[-/ ]?\s*(?:Z?R)?\s*(\d{2})(?!\d)\s*(?:(\d{2,3})\s*([A-Z])\b)?/i.exec(s);
  return m && { size: `${m[1]}/${m[2]} R${m[3]}`, min: m[4] ? m[4] + m[5].toUpperCase() : '' };
}

// ---- the size box ----
// Seven digits sit in fixed places in "235 / 45 / R20". Deleting one leaves its place empty and moves nothing else.
const PLACES = [0, 1, 2, 6, 7, 12, 13], SHAPE = '000 / 00 / R00';
export const GAP = '\u2007'; // a space as wide as a digit

// What the box holds: everything up to the last digit, and after adding, on to where the next digit goes.
export function boxText(digits, adding = false) {
  const last = digits.findLastIndex((d) => d);
  if (last < 0) return '';
  const end = adding && last < 6 ? PLACES[last + 1] : PLACES[last] + 1;
  return [...SHAPE.slice(0, end)].map((c, i) => { const p = PLACES.indexOf(i); return p < 0 ? c : digits[p] || GAP; }).join('');
}

// Every character of the full shape, for drawing: ghost characters are the ones not typed yet.
export const boxChars = (digits, text, ghost) => [...SHAPE].map((c, i) => {
  const p = PLACES.indexOf(i);
  return p < 0 ? { c, ghost: i >= text.length } : { c: digits[p] || ghost[p], ghost: !digits[p] };
});

// Works out one edit from what the box held before (digits, text) and what the browser left behind (raw, caret).
export function editSize(digits, text, raw, caret, forward = false) {
  const next = [...digits], after = raw.length - caret;
  const to = raw.slice(caret) === text.slice(text.length - after) && after <= text.length ? text.length - after : text.length;
  let from = 0;
  while (from < Math.min(caret, to) && raw[from] === text[from]) from++;
  const added = raw.slice(from, caret), whole = parseSize(added);
  if (whole) return { digits: [...whole.size.replace(/\D/g, '')], caret: SHAPE.length, min: whole.min, adding: true };
  const cut = PLACES.map((p, i) => (p >= from && p < to ? i : -1)).filter((i) => i >= 0);
  for (const i of cut) next[i] = '';
  const typed = added.replace(/\D/g, '');
  let at = PLACES.findIndex((p) => p >= from);
  if (at < 0) at = 7;
  if (added) {
    for (const d of typed) if (at < 7) next[at++] = d;
    return { digits: next, caret: PLACES[at] ?? SHAPE.length, adding: true };
  }
  // Only a slash, space or R was deleted: take the digit beside it, so the key never seems stuck.
  if (!cut.length && to > from) { at = forward ? at : at - 1; if (at >= 0 && at < 7) next[at] = ''; }
  else if (cut.length) at = cut[0];
  return { digits: next, caret: PLACES[Math.max(0, at)] ?? SHAPE.length, adding: false };
}

// The EU label for one tyre, from whichever shops show it. Starts with the cheapest offer's own version of the tyre.
export function labelFor(offers, known) {
  const has = (o) => o.fuel && o.wet && o.noise, same = (a, b) => a.fuel === b.fuel && a.wet === b.wet && a.noise === b.noise;
  const top = offers[0], rated = [...offers, ...known].filter(has);
  const pick = (has(top) && top) || (top.ean && rated.find((o) => o.ean === top.ean)) || rated[0];
  if (!pick) return null;
  const { fuel, wet, noise } = pick;
  return { fuel, wet, noise, noiseClass: pick.noise_class ?? rated.find((o) => same(o, pick) && o.noise_class)?.noise_class ?? '', shop: pick.shop, varies: rated.some((o) => !same(o, pick)) };
}

export function parseRating(s) {
  const m = /^\s*(\d{2,3})\s*([A-Z])\s*$/i.exec(s);
  return m && SPEEDS.includes(m[2].toUpperCase()) ? { minLoad: +m[1], minSpeed: m[2].toUpperCase() } : null;
}

export function special(o) {
  const s = `${o.model} ${o.spec}`;
  if (/\bDEMO\b/i.test(s)) return 'ex-demo';
  if (/\bDOT ?20\d\d/i.test(s)) return 'old stock';
  if (/remould|retread/i.test(s)) return 'remould';
  if (/run ?flat|\b(RFT|ROF|SSR|ZP|EMT|HRS|RSC)\b/i.test(s)) return 'run-flat';
  return '';
}

const suits = (o, z) =>
  (!z.minLoad || +o.load >= z.minLoad) && (!z.minSpeed || SPEEDS.indexOf(o.speed) >= SPEEDS.indexOf(z.minSpeed));

const seasonFromModel = (s) =>
  /all ?-?season|all ?-?weather|\b4 ?-?seasons?\b|\b4S\d?\b|4s2|crossclimate|quatrac|weather ?(control|proof)|season ?proof/i.test(s) ? 'all-season'
    : /winter|\bice\b|snow|blizzak|i\*?cept|winguard|alpin|ultra ?grip|sottozero|wintrac/i.test(s) ? 'winter' : '';

// Tyres.ie files SUV tyres without a season. Take it from the same barcode or model elsewhere, then from the name.
function fillSeasons(rows) {
  const id = (o) => norm(o.brand + o.model), known = new Map();
  for (const o of rows) if (o.season) { if (o.ean) known.set(o.ean, o.season); known.set(id(o), o.season); }
  for (const o of rows) o.season ||= known.get(o.ean) ?? known.get(id(o)) ?? seasonFromModel(o.model);
}

// checks: every check for this size, newest day first. Picks each shop's latest prices and the ones before.
export function pickChecks(checks) {
  const latest = {}, before = {};
  for (const c of checks) {
    if (!c.offers || c.status === 'running') continue;
    if (!latest[c.source]) latest[c.source] = c;
    else before[c.source] ??= c;
  }
  return { latest, before };
}

export const isWatched = (w, o) => (w.ean && o.ean === w.ean) || (norm(o.brand) === norm(w.brand) && norm(o.model) === norm(w.model));

// mine: this person's own saved entry for the size.
export function analyse({ mine, rating, settings, latest, before, offers }) {
  const zone = { watch: mine?.watch ?? [], car: mine?.car, minLoad: mine?.min_load, minSpeed: mine?.min_speed, ...(rating ?? {}) };
  const tierOf = (o) => ['premium', 'mid'].find((t) => settings.tiers[t].some((b) => norm(b) === norm(o.brand))) ?? 'budget';
  const rows = offers.map((o) => ({ ...o, price: +o.price }));
  fillSeasons(rows);
  const nowIds = new Set(Object.values(latest).map((c) => c.id)), oldIds = new Set(Object.values(before).map((c) => c.id));
  const current = rows.filter((o) => nowIds.has(o.check_id) && suits(o, zone));
  const earlier = rows.filter((o) => oldIds.has(o.check_id) && suits(o, zone));
  const normal = current.filter((o) => !special(o));

  const rated = new Map(); // ratings belong to the tyre, not the day, so an earlier check can fill a gap
  for (const o of rows) if (o.fuel && !special(o)) { const k = tyreKey(o); if (!rated.has(k)) rated.set(k, []); rated.get(k).push(o); }
  const withLabel = (list) => labelFor(list, rated.get(tyreKey(list[0])) ?? []);

  const groups = new Map();
  for (const o of normal) { const k = tyreKey(o); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); }
  const tyres = [...groups.values()].map((g) => {
    g.sort((a, b) => a.price - b.price);
    const shops = g.filter((o, i) => g.findIndex((x) => x.shop === o.shop) === i);
    const season = g.find((o) => o.season)?.season ?? '';
    return { ...g[0], season, tier: tierOf(g[0]), shops, label: withLabel(g), odd: shops.length > 1 && g[0].price < shops[1].price * 0.8 };
  }).sort((a, b) => a.price - b.price);

  const watched = zone.watch.map((w) => {
    const isIt = (o) => isWatched(w, o);
    const found = normal.filter(isIt).sort((a, b) => a.price - b.price);
    const shops = found.filter((o, i) => found.findIndex((x) => x.shop === o.shop) === i);
    const past = earlier.filter(isIt).map((o) => o.price);
    return { brand: w.brand, model: w.model, shops, label: shops.length ? withLabel(found) : null, change: shops.length && past.length ? shops[0].price - Math.min(...past) : null };
  });

  // Compared shop by shop, so a shop that was missed can't look like a price change.
  const was = new Map(earlier.map((o) => [offerKey(o), o.price]));
  const drops = normal.map((o) => ({ ...o, was: was.get(offerKey(o)) })).filter((o) => o.was - o.price >= 3)
    .sort((a, b) => b.was - b.price - (a.was - a.price))
    .filter((o, i, a) => a.findIndex((x) => offerKey(x) === offerKey(o)) === i).slice(0, 10);

  return { zone, tyres, watched, drops, compared: earlier.length > 0, extras: current.length - normal.length, unclear: tyres.filter((t) => !t.season).length };
}
