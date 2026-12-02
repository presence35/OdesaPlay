import { useEffect, useRef, useState } from 'react';

// The breathing bubble from the apophenia project: three concentric rings, a
// glowing core, one number inside. There it cycles inhale/hold/exhale/rest;
// here it is a single 4.2 s exhale after a wave that hurt, because the game is
// a stress valve and sometimes the valve needs opening.

interface Props {
  label: string;
  guide: string;
  onDone: () => void;
}

const TOTAL = 4200;

export default function BreathBreak({ label, guide, onDone }: Props) {
  const done = useRef(onDone);
  done.current = onDone;
  const [tick, setTick] = useState(4);
  const [shrink, setShrink] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => setShrink(true));
    const beats = [1, 2, 3].map(i => setTimeout(() => setTick(4 - i), i * (TOTAL / 4)));
    const end = setTimeout(() => done.current(), TOTAL);
    return () => { cancelAnimationFrame(raf); beats.forEach(clearTimeout); clearTimeout(end); };
  }, []);

  const scale = shrink ? 0.82 : 1.22;
  const ease = 'transform 4200ms cubic-bezier(0.4,0,0.2,1)';
  const emerald = '#34d399';

  return (
    <div
      // Deliberately not dismissable: a panic tap during the previous wave
      // killed the one moment of calm in the run.
      className="absolute inset-0 z-[72] flex flex-col items-center justify-center bg-slate-950/85 backdrop-blur-sm"
    >
      <div className="relative flex h-[210px] w-[210px] items-center justify-center">
        {/* Ambient pulse ring. */}
        <div
          className="absolute h-[200px] w-[200px] rounded-full border"
          style={{
            transform: `scale(${scale})`,
            transition: ease,
            borderColor: 'rgba(52,211,153,0.45)',
            background: 'radial-gradient(circle, rgba(52,211,153,0.16), transparent 70%)',
          }}
        />
        {/* Sweeping ring, drawn as a masked conic gradient. */}
        <div
          className="absolute h-[160px] w-[160px] rounded-full"
          style={{
            transform: `scale(${scale * 1.08})`,
            transition: ease,
            background: 'conic-gradient(from 0deg, rgba(52,211,153,0.7), rgba(5,150,105,0.15), rgba(52,211,153,0.7))',
            WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
          }}
        />
        {/* Core orb. */}
        <div
          className="absolute flex h-[136px] w-[136px] items-center justify-center rounded-full border-[2.5px]"
          style={{
            transform: `scale(${scale})`,
            transition: ease,
            borderColor: emerald,
            background: 'radial-gradient(circle at 50% 42%, rgba(52,211,153,0.92), rgba(5,150,105,0.8) 55%, rgba(6,78,59,0.95) 100%)',
            boxShadow: '0 0 60px rgba(52,211,153,0.35)',
          }}
        >
          <span className="font-mono text-5xl font-black leading-none text-white tabular-nums">{tick}</span>
        </div>
      </div>

      <div className="mt-6 font-mono text-lg font-black uppercase tracking-[0.2em]" style={{ color: emerald }}>
        {label}
      </div>
      <div className="mt-1 max-w-[260px] px-4 text-center text-[13px] leading-snug text-slate-300">
        {guide}
      </div>
    </div>
  );
}
