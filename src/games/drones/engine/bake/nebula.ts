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

// Real figures, drawn through their own stars. One entry per constellation, so
// a figure is never shown as a fragment of itself: either the whole shape is on
// screen and named, or nothing is drawn.
export type ConstellationFigure = {
  en: string;
  uk: string;
  lines: [number, number][][];
};

export const CONSTELLATIONS: ConstellationFigure[] = [
  {
    en: 'Big Dipper', uk: 'Великий Ківш',
    // Alkaid - Mizar - Alioth - Megrez - Dubhe - Merak - Phecda - Megrez:
    // handle, then the bowl closed back onto the handle.
    lines: [[
      [13.792, 49.313], [13.399, 54.925], [12.901, 55.960], [12.257, 57.033],
      [11.062, 61.751], [11.031, 56.382], [11.897, 53.695], [12.257, 57.033],
    ]],
  },
  {
    en: 'Cassiopeia', uk: 'Кассіопея',
    lines: [[
      [1.907, 63.670], [1.430, 60.235], [0.945, 60.717], [0.675, 56.537], [0.153, 59.150],
    ]],
  },
  {
    en: 'Orion', uk: 'Оріон',
    lines: [[
      [5.920, 7.407], [5.419, 6.350], [5.533, -0.299], [5.604, -1.202],
      [5.679, -1.943], [5.796, -9.670], [5.242, -8.202], [5.920, 7.407],
    ]],
  },
  {
    en: 'Cygnus', uk: 'Лебідь',
    lines: [
      [[20.691, 45.280], [20.371, 40.257], [19.512, 27.960]],
      [[20.371, 40.257], [20.770, 33.970]],
      [[20.371, 40.257], [19.750, 45.131]],
    ],
  },
  {
    en: 'Lyra', uk: 'Ліра',
    lines: [[[18.616, 38.784], [18.835, 33.363], [18.982, 32.690], [18.616, 38.784]]],
  },
  {
    en: 'Scorpius', uk: 'Скорпіон',
    lines: [[
      [16.006, -22.622], [16.490, -26.432], [17.622, -42.998], [17.560, -37.104], [16.490, -26.432],
    ]],
  },
  {
    en: 'Leo', uk: 'Лев',
    lines: [[
      [10.140, 11.967], [10.333, 19.841], [11.235, 20.524], [11.818, 14.572],
    ]],
  },
  {
    en: 'Gemini', uk: 'Близнюки',
    lines: [
      [[7.577, 31.888], [6.732, 25.131], [6.383, 22.514]],
      [[7.755, 28.026], [7.335, 21.982], [6.629, 16.399]],
      [[7.577, 31.888], [7.755, 28.026]],
    ],
  },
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
