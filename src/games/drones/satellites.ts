// Real satellites over Ukraine, from Celestrak's two-line elements.
//
// The sky is Odesa's, so a satellite only earns a flyover when its sub-point is
// inside the country. Every other minute the game is silent: a fake pass would
// be cheaper, but a caption that claims "ISS over Ukraine" has to be true.
//
// The propagation here is Keplerian on the TLE's mean elements, not SGP4. TLEs
// carry enough perturbation to drift a few tens of kilometres over a day, which
// is invisible when the only question is "is this thing above Ukraine". It also
// keeps the game free of a dependency: forty lines instead of a library.

const STATIONS_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=stations&FORMAT=tle';
const STARLINK_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=starlink&FORMAT=tle';
const CACHE_MS = 24 * 60 * 60 * 1000;
const RETRY_MS = 5 * 60 * 1000;

const MU = 398600.4418; // km^3 / s^2
const EARTH_R = 6378.137; // km
const J2 = 1.08263e-3;
const DEG = Math.PI / 180;

// Ukraine's bounding box, generous on every side: a satellite whose sub-point
// is over the Black Sea just off Odesa is still "over Ukraine" to the player.
const UKRAINE = { latMin: 44.2, latMax: 52.6, lonMin: 22.0, lonMax: 40.2 };

export interface SatPass {
  name: string;
  lat: number;
  lon: number;
}

interface Tle {
  name: string;
  line1: string;
  line2: string;
}

/**
 * A satellite as seven integers: everything `subPoint` reads, quantized to
 * what "is this over the country" can tell apart. A TLE costs 140 bytes of
 * names, checksums and fixed columns; this costs 50, and no caption ever names
 * a Starlink - it counts them.
 *
 * [epoch (s since J2000), inc (1e-3 deg), raan (1e-3 deg), ecc (1e-7),
 *  argp (1e-3 deg), mean anomaly (1e-3 deg), mean motion (1e-6 rev/day)]
 *
 * 1e-3 deg of orbit is about 7 km on the ground: more than the 0.1 deg the
 * country test cares about, so the quantization never changes an answer.
 */
type Orb = [number, number, number, number, number, number, number];
interface NamedOrb { name: string; orb: Orb }

const J2000_SEC = Date.UTC(2000, 0, 1, 12) / 1000;
const STAR_CACHE = 'odesaplay:starlink:v2';

let stations: NamedOrb[] | null = null;
let stationsLoading: Promise<void> | null = null;
let stationsFailedAt = 0;

let starlink: Orb[] | null = null;
let starlinkLoading: Promise<void> | null = null;
let starlinkFailedAt = 0;

function parseTles(text: string): Tle[] {
  const lines = text.split(/\r?\n/).map(l => l.trimEnd());
  const out: Tle[] = [];
  for (let i = 0; i + 2 < lines.length; i++) {
    if (!lines[i + 1].startsWith('1 ') || !lines[i + 2].startsWith('2 ')) continue;
    out.push({ name: lines[i].trim(), line1: lines[i + 1], line2: lines[i + 2] });
    i += 2;
  }
  // The two big crewed stations lead: if one of them happens to be up there,
  // that is the pass worth a caption. Everything else is still real.
  const rank = (t: Tle) => (/ISS|ZARYA|TIANHE|TIANGONG|CSS/.test(t.name.toUpperCase()) ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b));
}

function readCache(key: string, maxAge = CACHE_MS): Tle[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; list?: Tle[] };
    if (!parsed.at || !Array.isArray(parsed.list) || Date.now() - parsed.at > maxAge) return null;
    return parsed.list.length ? parsed.list : null;
  } catch {
    return null;
  }
}

function writeCache(key: string, list: Tle[]) {
  try {
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), list }));
  } catch {
    // Private mode or a full quota: the pass is a garnish, not the game.
  }
}

const packOrbs = (list: Orb[]) => list.map(o => o.join(',')).join(';');

function readStarCache(maxAge = CACHE_MS): Orb[] | null {
  try {
    const raw = localStorage.getItem(STAR_CACHE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; packed?: string };
    if (!parsed.at || typeof parsed.packed !== 'string' || Date.now() - parsed.at > maxAge) return null;
    const list = parsed.packed
      .split(';')
      .map(row => row.split(',').map(Number) as unknown as Orb);
    return list.length ? list : null;
  } catch {
    return null;
  }
}

function writeStarCache(list: Orb[]) {
  try {
    localStorage.setItem(STAR_CACHE, JSON.stringify({ at: Date.now(), packed: packOrbs(list) }));
  } catch {
    // Private mode or a full quota: the pass is a garnish, not the game.
  }
}

/**
 * TLEs only change daily, so one fetch a day and one retry window. The response
 * is 1.4 MB of Starlink lines and that is Celestrak's size to set; the browser
 * cache is left on so a reload does not pay for it twice.
 */
async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { cache: 'default' });
  if (!res.ok) throw new Error(`TLE ${res.status}`);
  return res.text();
}

export function ensureSatellites(): Promise<void> {
  if (stations) return Promise.resolve();
  if (stationsLoading) return stationsLoading;
  if (stationsFailedAt && Date.now() - stationsFailedAt < RETRY_MS) return Promise.resolve();
  stationsLoading = (async () => {
    const cached = readCache('odesaplay:tles:v1');
    const list = cached ?? parseTles(await fetchText(STATIONS_URL));
    if (!list.length) throw new Error('TLE empty');
    if (!cached) writeCache('odesaplay:tles:v1', list);
    stations = list.map(t => ({ name: shortName(t.name), orb: toOrb(t) }));
  })()
    .catch(() => {
      // The cache is the fallback, not a nicety: a TLE a week old still puts a
      // satellite inside the country box. The sky is only bare when there is
      // nothing cached at all.
      const stale = readCache('odesaplay:tles:v1', Infinity);
      if (stale) stations = stale.map(t => ({ name: shortName(t.name), orb: toOrb(t) }));
      else stationsFailedAt = Date.now();
    })
    .finally(() => { stationsLoading = null; });
  return stationsLoading;
}

/** The Starlink shell: thousands of satellites, fetched once a day, read-only. */
export function ensureStarlink(): Promise<void> {
  if (starlink) return Promise.resolve();
  if (starlinkLoading) return starlinkLoading;
  if (starlinkFailedAt && Date.now() - starlinkFailedAt < RETRY_MS) return Promise.resolve();
  starlinkLoading = (async () => {
    const cached = readStarCache();
    if (cached) { starlink = cached; return; }
    const list = parseTles(await fetchText(STARLINK_URL));
    if (!list.length) throw new Error('TLE empty');
    starlink = list.map(toOrb);
    writeStarCache(starlink);
  })()
    .catch(() => {
      const stale = readStarCache(Infinity);
      if (stale) starlink = stale;
      else starlinkFailedAt = Date.now();
    })
    .finally(() => { starlinkLoading = null; });
  return starlinkLoading;
}

/** TLE text to the seven numbers, quantized. The only place the columns are read. */
function toOrb(t: Tle): Orb {
  const l1 = t.line1;
  const l2 = t.line2;
  const yy = Number(l1.slice(18, 20));
  const doy = Number(l1.slice(20, 32));
  const year = yy < 57 ? 2000 + yy : 1900 + yy;
  const epoch = Math.round(
    (Date.UTC(year, 0, 1) + (doy - 1) * 86400000) / 1000 - J2000_SEC,
  );
  return [
    epoch,
    Math.round(Number(l2.slice(8, 16)) * 1e3),
    Math.round(Number(l2.slice(17, 25)) * 1e3),
    Math.round(Number(`0.${l2.slice(26, 33).trim()}`) * 1e7),
    Math.round(Number(l2.slice(34, 42)) * 1e3),
    Math.round(Number(l2.slice(43, 51)) * 1e3),
    Math.round(Number(l2.slice(52, 63)) * 1e6),
  ];
}

/** Greenwich mean sidereal time, radians. */
function gmst(ms: number): number {
  const jd = ms / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const deg = 280.46061837 + 360.98564736629 * (jd - 2451545)
    + 0.000387933 * t * t - (t * t * t) / 38710000;
  return ((deg % 360) + 360) % 360 * DEG;
}

function subPoint(o: Orb, ms: number): { lat: number; lon: number } {
  const inc = o[1] * 1e-3 * DEG;
  const raan = o[2] * 1e-3 * DEG;
  const ecc = o[3] * 1e-7;
  const argp = o[4] * 1e-3 * DEG;
  const meanAnomaly = o[5] * 1e-3 * DEG;
  const n = (o[6] * 1e-6 * 2 * Math.PI) / 86400; // rad/s
  const a = Math.cbrt(MU / (n * n));

  // First-order J2: the equator's bulge walks the node and the perigee, which
  // over a day is worth more than a degree. Ignoring it put the sub-point
  // about 180 km off; with it, the country test stays honest for days.
  const p = a * (1 - ecc * ecc);
  const j2 = 1.5 * J2 * (EARTH_R / p) ** 2 * n;
  const dt = ms / 1000 - J2000_SEC - o[0];
  const raanNow = raan - j2 * Math.cos(inc) * dt;
  const argpNow = argp + 0.5 * j2 * (5 * Math.cos(inc) ** 2 - 1) * dt;
  const m = meanAnomaly + n * (1 + 0.75 * J2 * (EARTH_R / p) ** 2
    * Math.sqrt(1 - ecc * ecc) * (3 * Math.cos(inc) ** 2 - 1)) * dt;

  let e = m;
  for (let i = 0; i < 6; i++) e = m + ecc * Math.sin(e);
  const nu = 2 * Math.atan2(
    Math.sqrt(1 + ecc) * Math.sin(e / 2),
    Math.sqrt(1 - ecc) * Math.cos(e / 2),
  );
  const r = a * (1 - ecc * Math.cos(e));

  const u = argpNow + nu;
  const cosU = Math.cos(u), sinU = Math.sin(u);
  const cosI = Math.cos(inc), sinI = Math.sin(inc);
  const xp = r * (Math.cos(raanNow) * cosU - Math.sin(raanNow) * sinU * cosI);
  const yp = r * (Math.sin(raanNow) * cosU + Math.cos(raanNow) * sinU * cosI);
  const zp = r * (sinU * sinI);

  // ECI to ECEF: rotate the orbit with the Earth under it.
  const g = gmst(ms);
  const x = xp * Math.cos(g) + yp * Math.sin(g);
  const y = -xp * Math.sin(g) + yp * Math.cos(g);
  return {
    lat: Math.atan2(zp, Math.hypot(x, y)) / DEG,
    lon: Math.atan2(y, x) / DEG,
  };
}

/** "ISS (ZARYA)" â†’ "ISS": the captions are eleven characters wide at most. */
function shortName(name: string): string {
  return name.split('(')[0].trim().toUpperCase() || 'SAT';
}

export function satelliteOverUkraine(now = Date.now()): SatPass | null {
  if (!stations) return null;
  for (const s of stations) {
    const { lat, lon } = subPoint(s.orb, now);
    if (lat < UKRAINE.latMin || lat > UKRAINE.latMax) continue;
    if (lon < UKRAINE.lonMin || lon > UKRAINE.lonMax) continue;
    return { name: s.name, lat, lon };
  }
  return null;
}

/**
 * How many Starlinks are above Ukraine right now. Thousands of them mean the
 * shell crosses several times a day, and in the first weeks after a launch they
 * fly as a train - which is the sight worth showing. Counted, not named: the
 * caption says "STARLINK Ã—6", so the names were never kept.
 */
export function starlinkCountOverUkraine(now = Date.now(), limit = 999): number {
  if (!starlink) return 0;
  let n = 0;
  for (const orb of starlink) {
    const { lat, lon } = subPoint(orb, now);
    if (lat < UKRAINE.latMin || lat > UKRAINE.latMax) continue;
    if (lon < UKRAINE.lonMin || lon > UKRAINE.lonMax) continue;
    n++;
    if (n >= limit) break;
  }
  return n;
}

/**
 * The count shown to the player. The raw number moves by several satellites a
 * minute, so two runs a few minutes apart said "×36" and "×42" and the label
 * read as random. It is counted once per night and then held: still tonight's
 * real shell, no longer a different figure every launch.
 */
export function starlinkCountTonight(): number {
  const day = new Date().toISOString().slice(0, 10);
  try {
    const raw = localStorage.getItem('drones_starlink_night');
    if (raw) {
      const v = JSON.parse(raw) as { day?: string; n?: number };
      if (v.day === day && typeof v.n === 'number' && v.n > 0) return v.n;
    }
  } catch {}
  const n = starlinkCountOverUkraine();
  if (n > 0) {
    try { localStorage.setItem('drones_starlink_night', JSON.stringify({ day, n })); } catch {}
  }
  return n;
}

