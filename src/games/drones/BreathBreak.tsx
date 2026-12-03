import { useEffect, useRef, useState } from 'react';

// Two words and a lung. The bubble breathes in for half the time and out for
// the other half; there is nothing to count and nothing to read.

interface Props {
  inhale: string;
  inhaleSub: string;
  exhale: string;
  exhaleSub: string;
  onDone: () => void;
}

const HALF = 2600;

export default function BreathBreak({ inhale, inhaleSub, exhale, exhaleSub, onDone }: Props) {
  const done = useRef(onDone);
  done.current = onDone;
  const [out, setOut] = useState(false);

  useEffect(() => {
    const swap = setTimeout(() => setOut(true), HALF);
    const end = setTimeout(() => done.current(), HALF * 2);
    return () => { clearTimeout(swap); clearTimeout(end); };
  }, []);

  // In goes wide, out comes back in. The ring lags slightly behind the orb, so
  // the whole thing reads as air rather than a progress bar.
  const scale = out ? 0.8 : 1.16;
  const ease = `transform ${HALF}ms cubic-bezier(0.37,0,0.28,1)`;
  const emerald = '#34d399';

  return (
    <div
      // Deliberately not dismissable: a panic tap during the previous wave
      // killed the one moment of calm in the run.
      className="absolute inset-0 z-[72] flex flex-col items-center justify-center bg-slate-950/85 backdrop-blur-sm"
    >
      <div className="font-mono text-2xl font-black uppercase tracking-[0.22em]" style={{ color: emerald }}>
        {out ? exhale : inhale}
      </div>
      <div className="mb-8 mt-1.5 font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400">
        {out ? exhaleSub : inhaleSub}
      </div>

      <div className="relative flex h-[210px] w-[210px] items-center justify-center">
        <div
          className="absolute h-[200px] w-[200px] rounded-full border"
          style={{
            transform: `scale(${scale})`,
            transition: ease,
            borderColor: 'rgba(52,211,153,0.45)',
            background: 'radial-gradient(circle, rgba(52,211,153,0.16), transparent 70%)',
          }}
        />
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
        <div
          className="absolute h-[136px] w-[136px] rounded-full border-[2.5px]"
          style={{
            transform: `scale(${scale})`,
            transition: ease,
            borderColor: emerald,
            background: 'radial-gradient(circle at 50% 42%, rgba(52,211,153,0.92), rgba(5,150,105,0.8) 55%, rgba(6,78,59,0.95) 100%)',
            boxShadow: '0 0 60px rgba(52,211,153,0.35)',
          }}
        />
      </div>
    </div>
  );
}
