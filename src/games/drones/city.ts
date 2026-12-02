// "The lights come back · <your city> repairs". Asking a geolocation API is
// far cheaper than keeping a Ukrainian IP range table fresh on the server, and
// the answer is cached for a day so it is one request per device per day.
// Everything fails quietly to Odesa.

const KEY = 'drones_city';
const TTL = 24 * 60 * 60 * 1000;

type Cached = { city: string; lat: number; lon: number; at: number };

const FALLBACK: Cached = { city: 'Odesa', lat: 46.4857, lon: 30.7438, at: 0 };

function read(): Cached | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Cached;
    if (typeof c.city === 'string' && c.city) return c;
  } catch {}
  return null;
}

export function cachedCity(): string {
  return read()?.city || FALLBACK.city;
}

export function cachedLocation(): { lat: number; lon: number } {
  const c = read();
  return c && Number.isFinite(c.lat) ? { lat: c.lat, lon: c.lon } : { lat: FALLBACK.lat, lon: FALLBACK.lon };
}

export async function resolveCity(): Promise<string> {
  const cached = read();
  if (cached && Date.now() - cached.at < TTL) return cached.city;

  try {
    const res = await fetch('https://ipwho.is/');
    if (!res.ok) return cachedCity();
    const data = await res.json();
    const city: string = data?.city || '';
    if (!data?.success || !city) return cachedCity();
    const next: Cached = {
      city,
      lat: Number(data.latitude) || FALLBACK.lat,
      lon: Number(data.longitude) || FALLBACK.lon,
      at: Date.now(),
    };
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {}
    return city;
  } catch {
    return cachedCity();
  }
}
