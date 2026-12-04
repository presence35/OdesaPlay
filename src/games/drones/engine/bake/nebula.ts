export interface RealStar {
  ra: number;
  dec: number;
  mag: number;
  warm?: boolean;
}

// Naked-eye stars in J2000 RA (hours) and Dec (degrees).
export const REAL_STARS: RealStar[] = [
  { ra: 6.75, dec: -16.7, mag: -1.4, warm: false }, // Sirius
  { ra: 6.40, dec: -52.7, mag: -0.7, warm: true },  // Canopus
  { ra: 14.26, dec: 19.2, mag: 0.0, warm: true },   // Arcturus
  { ra: 18.62, dec: 38.8, mag: 0.0, warm: false },  // Vega
  { ra: 5.28, dec: 46.0, mag: 0.1, warm: true },    // Capella
  { ra: 5.24, dec: -8.2, mag: 0.1, warm: false },   // Rigel
  { ra: 7.66, dec: 5.2, mag: 0.3, warm: false },    // Procyon
  { ra: 5.92, dec: 7.4, mag: 0.4, warm: true },     // Betelgeuse
  { ra: 1.63, dec: -57.2, mag: 0.5, warm: false },  // Achernar
  { ra: 19.85, dec: 8.9, mag: 0.8, warm: false },   // Altair
  { ra: 4.60, dec: 16.5, mag: 0.9, warm: true },    // Aldebaran
  { ra: 16.49, dec: -26.4, mag: 1.0, warm: true },  // Antares
  { ra: 13.42, dec: -11.2, mag: 1.0, warm: false }, // Spica
  { ra: 7.75, dec: 28.0, mag: 1.1, warm: true },    // Pollux
  { ra: 22.96, dec: -29.6, mag: 1.2, warm: false }, // Fomalhaut
  { ra: 20.69, dec: 45.3, mag: 1.3, warm: false },  // Deneb
  { ra: 10.14, dec: 12.0, mag: 1.4, warm: false },  // Regulus
  { ra: 7.58, dec: 31.9, mag: 1.6, warm: false },   // Castor
  { ra: 5.42, dec: 6.4, mag: 1.6, warm: false },    // Bellatrix
  { ra: 5.60, dec: -1.2, mag: 1.7, warm: false },   // Alnilam
  { ra: 5.68, dec: -1.9, mag: 1.8, warm: false },   // Alnitak
  { ra: 2.53, dec: 89.3, mag: 2.0, warm: true },    // Polaris
  { ra: 11.06, dec: 61.8, mag: 1.8, warm: false },  // Dubhe
  { ra: 6.98, dec: -29.0, mag: 1.5, warm: false },  // Adhara
  { ra: 11.03, dec: 56.4, mag: 2.4, warm: false },  // Merak
  { ra: 11.90, dec: 53.7, mag: 2.4, warm: false },  // Phecda
  { ra: 12.26, dec: 57.0, mag: 3.3, warm: false },  // Megrez
  { ra: 12.90, dec: 56.0, mag: 1.8, warm: false },  // Alioth
  { ra: 13.40, dec: 54.9, mag: 2.2, warm: false },  // Mizar
  { ra: 13.79, dec: 49.3, mag: 1.9, warm: false },  // Alkaid
  { ra: 0.15, dec: 59.2, mag: 2.3, warm: true },    // Caph
  { ra: 0.68, dec: 56.5, mag: 2.2, warm: true },    // Schedar
  { ra: 0.95, dec: 60.7, mag: 2.2, warm: false },   // Gamma Cas
  { ra: 1.43, dec: 60.2, mag: 2.7, warm: false },   // Ruchbah
  { ra: 1.91, dec: 63.7, mag: 3.4, warm: false },   // Segin
  { ra: 18.83, dec: 33.4, mag: 3.5, warm: false },  // Sheliak
  { ra: 18.98, dec: 32.7, mag: 3.3, warm: true },   // Sulafat
  { ra: 20.37, dec: 40.3, mag: 2.2, warm: false },  // Sadr
  { ra: 20.77, dec: 34.0, mag: 2.5, warm: true },   // Gienah
  { ra: 19.75, dec: 45.1, mag: 2.9, warm: false },  // Delta Cygni
  { ra: 19.51, dec: 28.0, mag: 3.1, warm: true },   // Albireo
  { ra: 19.77, dec: 10.6, mag: 2.7, warm: true },   // Tarazed
  { ra: 16.00, dec: -22.6, mag: 2.3, warm: false }, // Dschubba
  { ra: 17.62, dec: -43.0, mag: 1.9, warm: true },  // Sargas
  { ra: 17.56, dec: -37.1, mag: 1.6, warm: false }, // Shaula
  { ra: 10.33, dec: 19.8, mag: 2.0, warm: true },   // Algieba
  { ra: 11.24, dec: 20.5, mag: 2.6, warm: false },  // Zosma
  { ra: 11.82, dec: 14.6, mag: 2.1, warm: false },  // Denebola
  { ra: 5.44, dec: 28.6, mag: 1.7, warm: false },   // Elnath
  { ra: 6.63, dec: 16.4, mag: 1.9, warm: true },    // Alhena
  { ra: 0.14, dec: 29.1, mag: 2.1, warm: false },   // Alpheratz
  { ra: 1.16, dec: 35.6, mag: 2.1, warm: true },    // Mirach
];

export const CONSTELLATION_LINES: [number, number][][] = [
  [[11.06, 61.8], [11.03, 56.4], [11.90, 53.7], [12.26, 57.0], [11.06, 61.8]],
  [[12.26, 57.0], [12.90, 56.0], [13.40, 54.9], [13.79, 49.3]],
  [[1.91, 63.7], [1.43, 60.2], [0.95, 60.7], [0.68, 56.5], [0.15, 59.2]],
  [[5.68, -1.9], [5.60, -1.2], [5.53, -0.3]],
  [[20.69, 45.3], [20.37, 40.3], [19.51, 28.0]],
  [[20.37, 40.3], [19.75, 45.1]],
  [[20.37, 40.3], [20.77, 34.0]],
  [[18.62, 38.8], [18.83, 33.4], [18.98, 32.7], [18.62, 38.8]],
  [[19.85, 8.9], [19.77, 10.6]],
  [[16.00, -22.6], [16.49, -26.4], [17.62, -43.0], [17.56, -37.1], [16.49, -26.4]],
  [[10.14, 12.0], [10.33, 19.8], [11.24, 20.5], [11.82, 14.6]],
  [[4.60, 16.5], [5.44, 28.6]],
  [[7.58, 31.9], [7.75, 28.0], [6.63, 16.4]],
  [[0.14, 29.1], [1.16, 35.6]],
];

// The same order as CONSTELLATION_LINES. Named by the stars each figure is drawn
// through, so a long press can say what it is.
export const CONSTELLATION_NAMES: { en: string; uk: string }[] = [
  { en: 'Big Dipper', uk: 'Великий Ківш' },
  { en: 'Big Dipper', uk: 'Великий Ківш' },
  { en: 'Cassiopeia', uk: 'Кассіопея' },
  { en: 'Orion', uk: 'Оріон' },
  { en: 'Cygnus', uk: 'Лебідь' },
  { en: 'Cygnus', uk: 'Лебідь' },
  { en: 'Cygnus', uk: 'Лебідь' },
  { en: 'Lyra', uk: 'Ліра' },
  { en: 'Aquila', uk: 'Орел' },
  { en: 'Scorpius', uk: 'Скорпіон' },
  { en: 'Leo', uk: 'Лев' },
  { en: 'Taurus', uk: 'Телець' },
  { en: 'Gemini', uk: 'Близнюки' },
  { en: 'Andromeda', uk: 'Андромеда' },
];

const observer = { lat: 46.4857, lon: 30.7438 };

export function setObserver(lat: number, lon: number) {
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    observer.lat = lat;
    observer.lon = lon;
  }
}

const DEG = Math.PI / 180;

export function localSidereal(at: Date): number {
  const jd = at.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545.0) / 36525;
  let gmst = 280.46061837 + 360.98564736629 * (jd - 2451545.0)
    + 0.000387933 * T * T - (T * T * T) / 38710000;
  gmst = ((gmst % 360) + 360) % 360;
  return (((gmst + observer.lon) % 360) + 360) % 360;
}

/** Stereographic projection centered on the zenith preserves constellation shapes. */
export function projectSkyStereographic(
  raHours: number,
  decDeg: number,
  lstDeg: number,
  w: number,
  h: number,
): { x: number; y: number } | null {
  const ha = (lstDeg - raHours * 15) * DEG;
  const dec = decDeg * DEG;
  const lat = observer.lat * DEG;
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(ha);
  const alt = Math.asin(Math.max(-1, Math.min(1, sinAlt)));
  if (alt < 2 * DEG) return null;

  const cosAlt = Math.cos(alt);
  const az = Math.atan2(
    -Math.cos(dec) * Math.sin(ha),
    Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(ha),
  );
  const k = 1 / (1 + sinAlt);
  // Face-up view of the sky: north up, east on the right, exactly as a player
  // lying on their back sees it. Mirroring this made every constellation read
  // as its reflection.
  const sx = cosAlt * Math.sin(az) * k;
  const sy = -cosAlt * Math.cos(az) * k;

  const scale = Math.max(w, h) * 0.56;
  const x = w * 0.5 + sx * scale;
  const y = h * 0.44 + sy * scale;
  if (x < -20 || x > w + 20 || y < -20 || y > h * 0.95) return null;
  return { x, y };
}
