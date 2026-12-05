import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';

// Two words and a lung. The orb breathes in for half the time and out for the
// other half; the rings lag behind it so the whole thing reads as air moving
// rather than a progress bar. There is nothing to count and nothing to read.

interface Props {
  inhale: string;
  inhaleSub: string;
  exhale: string;
  exhaleSub: string;
  onDone: () => void;
}

// Four seconds in, six out: a count is a real second here. The old break ran
// 2.6 s a side, which made the numbers tick at 650 ms and read as a stutter.
const IN_MS = 4000;
const OUT_MS = 6000;
const IN_COUNTS = 4;
const OUT_COUNTS = 6;
const EASE = [0.37, 0, 0.28, 1] as const;

export default function BreathBreak({ inhale, inhaleSub, exhale, exhaleSub, onDone }: Props) {
  const done = useRef(onDone);
  done.current = onDone;
  const [out, setOut] = useState(false);
  const [count, setCount] = useState(IN_COUNTS);

  useEffect(() => {
    const swap = setTimeout(() => { setOut(true); setCount(OUT_COUNTS); }, IN_MS);
    const end = setTimeout(() => done.current(), IN_MS + OUT_MS);
    return () => { clearTimeout(swap); clearTimeout(end); };
  }, []);

  // One tick per count, spread over the phase. Never below one: the last count
  // holds for the rest of the breath instead of showing a zero.
  useEffect(() => {
    const per = (out ? OUT_MS : IN_MS) / (out ? OUT_COUNTS : IN_COUNTS);
    const id = setInterval(() => setCount(c => (c > 1 ? c - 1 : c)), per);
    return () => clearInterval(id);
  }, [out]);

  // In goes wide, out comes back in.
  const target = out ? 0.8 : 1.2;
  const dur = (out ? OUT_MS : IN_MS) / 1000;
  const emerald = '#34d399';

  return (
    <div
      // Deliberately not dismissable: a panic tap during the previous wave
      // killed the one moment of calm in the run.
      className="absolute inset-0 z-[72] flex flex-col items-center justify-center bg-slate-950/85 backdrop-blur-sm"
    >
      <motion.div
        key={out ? 'out' : 'in'}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: 'easeOut' }}
        className="font-mono text-2xl font-black uppercase tracking-[0.22em]"
        style={{ color: emerald }}
      >
        {out ? exhale : inhale}
      </motion.div>

      <div className="relative mt-8 flex h-[220px] w-[220px] items-center justify-center">
        {/* The room the breath fills: a soft halo that brightens on the way in. */}
        <motion.div
          className="absolute h-[214px] w-[214px] rounded-full"
          animate={{ scale: target * 1.08, opacity: out ? 0.4 : 0.75 }}
          transition={{ duration: dur, ease: EASE }}
          style={{ background: 'radial-gradient(circle, rgba(52,211,153,0.22), transparent 68%)' }}
        />
        {/* Skin: one thin ring, breathing with the orb. */}
        <motion.div
          className="absolute h-[198px] w-[198px] rounded-full border"
          animate={{ scale: target, opacity: out ? 0.45 : 0.9 }}
          transition={{ duration: dur, ease: EASE }}
          style={{ borderColor: 'rgba(52,211,153,0.45)' }}
        />
        {/* A slow turning arc gives the rings something to do between breaths. */}
        <motion.div
          className="absolute h-[168px] w-[168px] rounded-full"
          animate={{ scale: target * 1.02, rotate: 360 }}
          transition={{
            scale: { duration: dur, ease: EASE },
            rotate: { duration: 9, repeat: Infinity, ease: 'linear' },
          }}
          style={{
            background: 'conic-gradient(from 0deg, rgba(52,211,153,0.85), rgba(5,150,105,0.12) 40%, rgba(52,211,153,0.85) 70%, rgba(5,150,105,0.1))',
            WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
            mask: 'radial-gradient(farthest-side, transparent calc(100% - 2px), #000 calc(100% - 2px))',
          }}
        />
        {/* The orb itself: hot centre, dark rim, a highlight that lifts as it fills. */}
        <motion.div
          className="absolute h-[132px] w-[132px] rounded-full border-[2.5px]"
          animate={{ scale: target }}
          transition={{ duration: dur, ease: EASE }}
          style={{
            borderColor: emerald,
            background: 'radial-gradient(circle at 50% 42%, rgba(52,211,153,0.92), rgba(5,150,105,0.8) 55%, rgba(6,78,59,0.95) 100%)',
            boxShadow: '0 0 60px rgba(52,211,153,0.35)',
          }}
        >
          <motion.span
            className="absolute left-1/2 top-[18%] h-[34px] w-[58px] -translate-x-1/2 rounded-full"
            animate={{ opacity: out ? 0.35 : 0.7, scale: out ? 0.85 : 1.1 }}
            transition={{ duration: dur, ease: EASE }}
            style={{ background: 'radial-gradient(ellipse, rgba(220,255,240,0.55), transparent 70%)', filter: 'blur(2px)' }}
          />
          {/* The count, in the circle, riding the orb's own breath: it shrinks
              with the exhale because it is part of the orb, not a label over it. */}
          <motion.span
            key={count}
            initial={{ opacity: 0, scale: 0.82 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.22, ease: 'easeOut' }}
            className="absolute inset-0 flex items-center justify-center font-mono text-4xl font-black tabular-nums"
            style={{ color: '#ecfdf5', textShadow: '0 2px 16px rgba(6,78,59,0.95)' }}
          >
            {count}
          </motion.span>
        </motion.div>
      </div>

      <motion.div
        key={out ? 'out-sub' : 'in-sub'}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.15 }}
        className="mt-6 font-mono text-[11px] uppercase tracking-[0.16em] text-slate-400"
      >
        {out ? exhaleSub : inhaleSub}
      </motion.div>
    </div>
  );
}
