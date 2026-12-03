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

let stations: Tle[] | null = null;
let stationsLoading: Promise<void> | null = null;
let stationsFailedAt = 0;

let starlink: Tle[] | null = null;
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

function readCache(key: string): Tle[] | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: number; list?: Tle[] };
    if (!parsed.at || !Array.isArray(parsed.list) || Date.now() - parsed.at > CACHE_MS) return null;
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

/** TLEs only change daily, so one fetch a day and one retry window. */
function ensure(url: string, cacheKey: string): Promise<void> {
  const busy = url === STARLINK_URL ? starlinkLoading : stationsLoading;
  const have = url === STARLINK_URL ? starlink : stations;
  const failed = url === STARLINK_URL ? starlinkFailedAt : stationsFailedAt;
  if (have) return Promise.resolve();
  if (busy) return busy;
  if (failed && Date.now() - failed < RETRY_MS) return Promise.resolve();
  const pending = (async () => {
    const cached = readCache(cacheKey);
    if (cached) {
      if (url === STARLINK_URL) starlink = cached; else stations = cached;
      return;
    }
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`TLE ${res.status}`);
    const list = parseTles(await res.text());
    if (!list.length) throw new Error('TLE empty');
    if (url === STARLINK_URL) starlink = list; else stations = list;
    writeCache(cacheKey, list);
  })()
    .catch(() => {
      if (url === STARLINK_URL) starlinkFailedAt = Date.now(); else stationsFailedAt = Date.now();
    })
    .finally(() => {
      if (url === STARLINK_URL) starlinkLoading = null; else stationsLoading = null;
    });
  if (url === STARLINK_URL) starlinkLoading = pending; else stationsLoading = pending;
  return pending;
}

export function ensureSatellites(): Promise<void> {
  return ensure(STATIONS_URL, 'odesaplay:tles:v1');
}

/** The Starlink shell: thousands of TLEs, fetched once a day, read-only. */
export function ensureStarlink(): Promise<void> {
  return ensure(STARLINK_URL, 'odesaplay:starlink:v1');
}

/** TLE epoch (year + fractional day) as a unix timestamp. */
function epochMs(line1: string): number {
  const yy = Number(line1.slice(18, 20));
  const doy = Number(line1.slice(20, 32));
  const year = yy < 57 ? 2000 + yy : 1900 + yy;
  return Date.UTC(year, 0, 1) + (doy - 1) * 86400000;
}

/** Greenwich mean sidereal time, radians. */
function gmst(ms: number): number {
  const jd = ms / 86400000 + 2440587.5;
  const t = (jd - 2451545) / 36525;
  const deg = 280.46061837 + 360.98564736629 * (jd - 2451545)
    + 0.000387933 * t * t - (t * t * t) / 38710000;
  return ((deg % 360) + 360) % 360 * DEG;
}

function subPoint(tle: Tle, ms: number): { lat: number; lon: number } {
  const l2 = tle.line2;
  const inc = Number(l2.slice(8, 16)) * DEG;
  const raan = Number(l2.slice(17, 25)) * DEG;
  const ecc = Number(`0.${l2.slice(26, 33).trim()}`);
  const argp = Number(l2.slice(34, 42)) * DEG;
  const meanAnomaly = Number(l2.slice(43, 51)) * DEG;
  const n = (Number(l2.slice(52, 63)) * 2 * Math.PI) / 86400; // rad/s
  const a = Math.cbrt(MU / (n * n));

  // First-order J2: the equator's bulge walks the node and the perigee, which
  // over a day is worth more than a degree. Ignoring it put the sub-point
  // about 180 km off; with it, the country test stays honest for days.
  const p = a * (1 - ecc * ecc);
  const j2 = 1.5 * J2 * (EARTH_R / p) ** 2 * n;
  const dt = (ms - epochMs(tle.line1)) / 1000;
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

/** "ISS (ZARYA)" → "ISS": the captions are eleven characters wide at most. */
function shortName(name: string): string {
  return name.split('(')[0].trim().toUpperCase() || 'SAT';
}

export function satelliteOverUkraine(now = Date.now()): SatPass | null {
  if (!stations) return null;
  for (const tle of stations) {
    const { lat, lon } = subPoint(tle, now);
    if (lat < UKRAINE.latMin || lat > UKRAINE.latMax) continue;
    if (lon < UKRAINE.lonMin || lon > UKRAINE.lonMax) continue;
    return { name: shortName(tle.name), lat, lon };
  }
  return null;
}

/**
 * Starlinks above Ukraine right now. Thousands of them mean the shell crosses
 * several times a day, and in the first weeks after a launch they fly as a
 * train — which is the sight worth showing.
 */
export function starlinksOverUkraine(now = Date.now(), limit = 6): SatPass[] {
  if (!starlink) return [];
  const out: SatPass[] = [];
  for (const tle of starlink) {
    const { lat, lon } = subPoint(tle, now);
    if (lat < UKRAINE.latMin || lat > UKRAINE.latMax) continue;
    if (lon < UKRAINE.lonMin || lon > UKRAINE.lonMax) continue;
    out.push({ name: shortName(tle.name), lat, lon });
    if (out.length >= limit) break;
  }
  return out;
}
