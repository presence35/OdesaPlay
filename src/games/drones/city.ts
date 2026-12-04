// "The lights come back · Odesa repairs". The game is set in Odesa and its sky
// is Odesa's sky, so the copy does not need to guess where the player is.
// There used to be a geolocation lookup here; it sent each player's IP to a
// third-party service every day without asking. Cached values from that era
// still load, and everything fails quietly to Odesa.

const KEY = 'drones_city';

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
