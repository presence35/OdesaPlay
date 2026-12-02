export type BlastStyle = 'simple' | 'streak' | 'advanced' | 'bloom' | 'mig';

export interface Blast {
  id: number;
  x: number;
  y: number;
  born: number;
  style: BlastStyle;
  kind: string;
  mid: number;
  tint: number;
  droneScale: number;
  spriteScale?: number;
  radius: number;
  seed: number;
  retro?: boolean;
}

const STYLE_MS: Record<BlastStyle, number> = { simple: 460, streak: 560, advanced: 720, bloom: 900, mig: 1200 };
export const blastMs = (style: BlastStyle) => STYLE_MS[style];

const STYLE_UNLOCK: Record<BlastStyle, number> = { simple: 1, streak: 4, advanced: 8, bloom: 14, mig: 99 };
const HEAVY = new Set(['tank', 'ballistic', 'cruise', 'kab', 'aviation']);

export const styleForKind = (kind: string, wave: number): BlastStyle => {
  if (kind === 'aviation') return 'mig';
  const unlocked = (Object.keys(STYLE_UNLOCK) as BlastStyle[])
    .filter(s => STYLE_UNLOCK[s] <= wave)
    .sort((a, b) => STYLE_UNLOCK[a] - STYLE_UNLOCK[b]);
  if (HEAVY.has(kind)) return unlocked[unlocked.length - 1];
  const withPieces = unlocked.filter(s => s !== 'bloom');
  return withPieces[withPieces.length - 1];
};

const PALETTE: Record<string, number> = {
  basic: 0xffc107, swooper: 0xff7800, weaver: 0xffc107, swarm: 0x86efac, tank: 0xffd500,
  cruise: 0xffbe5a, fpv: 0xffc107, ballistic: 0xfff0b4,
  kab: 0xff7800, aviation: 0xffd500,
};
export const paletteFor = (kind: string) => PALETTE[kind] ?? PALETTE.basic;
