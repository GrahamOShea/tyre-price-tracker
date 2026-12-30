// Turns saved offers into the lists shown on the page. No network or page access here.
const SPEEDS = ['L', 'M', 'N', 'P', 'Q', 'R', 'S', 'T', 'U', 'H', 'V', 'W', 'Y'];
export const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const tyreKey = (o) => [norm(o.brand), norm(o.model), o.load + o.speed].join('|');
const offerKey = (o) => [o.shop, tyreKey(o), o.ean || norm(o.spec)].join('|');

export function parseSize(s) {
  const m = /(\d{3})\s*[/ -]\s*(\d{2,3})\s*[-/ ]?\s*(?:Z?R)?\s*(\d{2})(?!\d)\s*(?:(\d{2,3})\s*([A-Z])\b)?/i.exec(s);
  return m && { size: `${m[1]}/${m[2]} R${m[3]}`, min: m[4] ? m[4] + m[5].toUpperCase() : '' };
}

// "235/45 R20" -> "235 / 45 / R20", the way the size box shows it.
export const prettySize = (size) => size.replace(/^(\d{3})\/(\d{2,3}) R(\d{2})$/, '$1 / $2 / R$3');

// Formats the size box after each keystroke. raw and caret are what the browser left behind, prev is what the box
// showed before, and removing is '', 'back' or 'forward'. Only digits count: the slashes and the R are filled in.
export function typeSize(raw, caret, prev = '', removing = '') {
  let d = raw.replace(/\D/g, ''), before = raw.slice(0, caret).replace(/\D/g, '').length;
  const atEnd = caret >= raw.length;
  // Deleting a slash or space takes the digit next to it too, so the key never seems stuck.
  if (removing && d === prev.replace(/\D/g, '') && !/R$/.test(prev)) {
    if (removing === 'forward') d = d.slice(0, before) + d.slice(before + 1);
    else if (before) { d = d.slice(0, before - 1) + d.slice(before); before--; }
  }
  if (d.length > 7 && !atEnd) d = d.slice(0, before) + d.slice(before + 1); // typing in the middle replaces
  d = d.slice(0, 7);
  const width = d.slice(0, 3), profile = d.slice(3, 5), rim = d.slice(5);
  const r = rim || (!removing && d.length === 5 && /r/i.test(raw)) ? `R${rim}` : '';
  let value = width;
  if (profile || (width.length === 3 && !removing)) value += ` / ${profile}`;
  if (r || (profile.length === 2 && !removing)) value += ` / ${r}`;
  let at = value.length;
  if (!atEnd) {
    at = 0;
    for (let n = 0; n < before && at < value.length; at++) if (/\d/.test(value[at])) n++;
    if (!removing) while (at < value.length && /\D/.test(value[at])) at++;
  }
  return { value, caret: at, width, profile, rim };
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

  const groups = new Map();
  for (const o of normal) { const k = tyreKey(o); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(o); }
  const tyres = [...groups.values()].map((g) => {
    g.sort((a, b) => a.price - b.price);
    const shops = g.filter((o, i) => g.findIndex((x) => x.shop === o.shop) === i);
    const season = g.find((o) => o.season)?.season ?? '';
    return { ...g[0], season, tier: tierOf(g[0]), shops, odd: shops.length > 1 && g[0].price < shops[1].price * 0.8 };
  }).sort((a, b) => a.price - b.price);

  const watched = zone.watch.map((w) => {
    const isIt = (o) => isWatched(w, o);
    const found = normal.filter(isIt).sort((a, b) => a.price - b.price);
    const shops = found.filter((o, i) => found.findIndex((x) => x.shop === o.shop) === i);
    const past = earlier.filter(isIt).map((o) => o.price);
    return { brand: w.brand, model: w.model, shops, change: shops.length && past.length ? shops[0].price - Math.min(...past) : null };
  });

  // Compared shop by shop, so a shop that was missed can't look like a price change.
  const was = new Map(earlier.map((o) => [offerKey(o), o.price]));
  const drops = normal.map((o) => ({ ...o, was: was.get(offerKey(o)) })).filter((o) => o.was - o.price >= 3)
    .sort((a, b) => b.was - b.price - (a.was - a.price))
    .filter((o, i, a) => a.findIndex((x) => offerKey(x) === offerKey(o)) === i).slice(0, 10);

  return { zone, tyres, watched, drops, compared: earlier.length > 0, extras: current.length - normal.length, unclear: tyres.filter((t) => !t.season).length };
}
