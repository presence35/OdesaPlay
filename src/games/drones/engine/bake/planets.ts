/**
 * The four planets a person can see from a city: where they really are.
 *
 * The elements are the JPL "approximate positions" set, valid 1800–2050: each
 * body is an ellipse whose shape, tilt and orientation drift linearly with
 * time, which is all a game needs. Kepler's equation is solved by Newton, the
 * Earth's own vector is subtracted, and the result is turned from ecliptic to
 * equatorial. Error is arcminutes over that span — far below what a 430 px sky
 * can show.
 */

const DEG = Math.PI / 180;
const J2000 = 2451545.0;

interface Elements {
  a: number; e: number; i: number; L: number; w: number; o: number;
  da: number; de: number; di: number; dL: number; dw: number; do: number;
}

// a (AU), e, i (deg), mean longitude L, longitude of perihelion, longitude of
// ascending node — then the per-century rates of the same six.
const ELEMENTS: Record<string, Elements> = {
  mercury: {
    a: 0.38709927, e: 0.20563593, i: 7.00497902, L: 252.25032350, w: 77.45779628, o: 48.33076593,
    da: 0.00000037, de: 0.00001906, di: -0.00594749, dL: 149472.67411175, dw: 0.16047689, do: -0.12534081,
  },
  venus: {
    a: 0.72333566, e: 0.00677672, i: 3.39467605, L: 181.97909950, w: 131.60246718, o: 76.67984255,
    da: 0.00000390, de: -0.00004107, di: -0.00078890, dL: 58517.81538729, dw: 0.00268329, do: -0.27769418,
  },
  earth: {
    a: 1.00000261, e: 0.01671123, i: -0.00001531, L: 100.46457166, w: 102.93768193, o: 0.0,
    da: 0.00000562, de: -0.00004392, di: -0.01294668, dL: 35999.37244981, dw: 0.32327364, do: 0.0,
  },
  mars: {
    a: 1.52371034, e: 0.09339410, i: 1.84969142, L: -4.55343205, w: -23.94362959, o: 49.55953891,
    da: 0.00001847, de: 0.00007882, di: -0.00813131, dL: 19140.30268499, dw: 0.44441088, do: -0.29257343,
  },
  jupiter: {
    a: 5.20288700, e: 0.04838624, i: 1.30439695, L: 34.39644051, w: 14.72847983, o: 100.47390909,
    da: -0.00011607, de: -0.00013253, di: -0.00183714, dL: 3034.74612775, dw: 0.21252668, do: 0.20469106,
  },
  saturn: {
    a: 9.53667594, e: 0.05386179, i: 2.48599187, L: 49.95424423, w: 92.59887831, o: 113.66242448,
    da: -0.00125060, de: -0.00050991, di: 0.00193609, dL: 1222.49362201, dw: -0.41897216, do: -0.28867794,
  },
};

export type PlanetKey = 'venus' | 'mars' | 'jupiter' | 'saturn';

export const PLANET_KEYS: PlanetKey[] = ['venus', 'mars', 'jupiter', 'saturn'];

export interface PlanetPosition {
  key: PlanetKey;
  /** Right ascension, hours. */
  ra: number;
  /** Declination, degrees. */
  dec: number;
  /** Distance from Earth, AU — the honest number a card can show. */
  dist: number;
}

function heliocentric(el: Elements, T: number) {
  const a = el.a + el.da * T;
  const e = el.e + el.de * T;
  const inc = (el.i + el.di * T) * DEG;
  const L = el.L + el.dL * T;
  const peri = el.w + el.dw * T;
  const node = (el.o + el.do * T) * DEG;
  const M = (((L - peri) % 360) + 360) % 360 * DEG;
  const wArg = (peri - el.o - el.do * T) * DEG;

  // Kepler, Newton: starts at M and converges in five steps for e < 0.21.
  let E = M;
  for (let i = 0; i < 8; i++) {
    const d = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    E -= d;
    if (Math.abs(d) < 1e-10) break;
  }
  const xv = a * (Math.cos(E) - e);
  const yv = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E);
  const r = Math.hypot(xv, yv);
  const v = Math.atan2(yv, xv);
  const u = v + wArg;
  return {
    x: r * (Math.cos(node) * Math.cos(u) - Math.sin(node) * Math.sin(u) * Math.cos(inc)),
    y: r * (Math.sin(node) * Math.cos(u) + Math.cos(node) * Math.sin(u) * Math.cos(inc)),
    z: r * Math.sin(u) * Math.sin(inc),
  };
}

export function planetPositions(at: Date): PlanetPosition[] {
  const jd = at.getTime() / 86400000 + 2440587.5;
  const T = (jd - J2000) / 36525;
  const earth = heliocentric(ELEMENTS.earth, T);
  const eps = 23.4393 * DEG;

  return PLANET_KEYS.map(key => {
    const p = heliocentric(ELEMENTS[key], T);
    const x = p.x - earth.x;
    const y = p.y - earth.y;
    const z = p.z - earth.z;
    const r = Math.hypot(x, y, z) || 1;
    // Ecliptic to equatorial: rotate about the ecliptic axis.
    const ye = y * Math.cos(eps) - z * Math.sin(eps);
    const ze = y * Math.sin(eps) + z * Math.cos(eps);
    const ra = ((Math.atan2(ye, x) / DEG) % 360 + 360) % 360 / 15;
    const dec = Math.asin(Math.max(-1, Math.min(1, ze / r))) / DEG;
    return { key, ra, dec, dist: r };
  });
}

/** Altitude and azimuth for an observer, so the card can show real numbers. */
export function altAz(raHours: number, decDeg: number, lstDeg: number, latDeg = 46.4857) {
  const ha = (lstDeg - raHours * 15) * DEG;
  const dec = decDeg * DEG;
  const lat = latDeg * DEG;
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) / DEG;
  const az = Math.atan2(
    -Math.cos(dec) * Math.sin(ha),
    Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(ha),
  ) / DEG;
  return { alt, az: ((az % 360) + 360) % 360 };
}
