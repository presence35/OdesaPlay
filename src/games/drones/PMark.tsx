import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import './pmark.css';

/**
 * The Presaince P, ported from the portfolio's PMark.
 *
 * The mark is the circle, not a tile: the P letter at 42% of the disc, a dark
 * #101014 face, one accent hairline, and a breath every eight seconds. Its
 * manners travel with it — a tap plays one of the five moves, hovering nods,
 * the letter leans toward the pointer, and a pull stretches it and lets it snap
 * back. Copying the component here rather than importing across repos is the
 * only way both projects can stay independent builds.
 */

const P_MOVES = ['roll', 'hop', 'bounce', 'spin', 'warp'] as const;
type PMove = (typeof P_MOVES)[number];

const MOVES: Record<PMove, { frames: Keyframe[]; duration: number; easing: string }> = {
  /* A full turn with a squash on the way out and a hop at the top. */
  roll: {
    duration: 880,
    easing: 'cubic-bezier(.34,.62,.3,1)',
    frames: [
      { transform: 'rotate(0deg) scale(1, 1)', offset: 0 },
      { transform: 'rotate(-14deg) scale(1.12, 0.88)', offset: 0.14 },
      { transform: 'rotate(180deg) scale(0.97, 1.03) translateY(-10px)', offset: 0.55 },
      { transform: 'rotate(348deg) scale(1.05, 0.95) translateY(0px)', offset: 0.84 },
      { transform: 'rotate(360deg) scale(1, 1)', offset: 1 },
    ],
  },
  /* Two hops, the second half the height of the first. */
  hop: {
    duration: 780,
    easing: 'cubic-bezier(.3,.6,.3,1)',
    frames: [
      { transform: 'translateY(0px) scale(1, 1)', offset: 0 },
      { transform: 'translateY(0px) scale(1.08, 0.92)', offset: 0.1 },
      { transform: 'translateY(-16px) scale(0.95, 1.05)', offset: 0.3 },
      { transform: 'translateY(0px) scale(1.07, 0.93)', offset: 0.48 },
      { transform: 'translateY(-7px) scale(0.98, 1.02)', offset: 0.66 },
      { transform: 'translateY(0px) scale(1.03, 0.97)', offset: 0.84 },
      { transform: 'translateY(0px) scale(1, 1)', offset: 1 },
    ],
  },
  /* Dropped from a little height and caught by its own squash. */
  bounce: {
    duration: 760,
    easing: 'cubic-bezier(.4,.1,.3,1)',
    frames: [
      { transform: 'translateY(-12px) scale(1, 1)', offset: 0 },
      { transform: 'translateY(0px) scale(1.15, 0.85)', offset: 0.34 },
      { transform: 'translateY(-5px) scale(0.96, 1.04)', offset: 0.56 },
      { transform: 'translateY(0px) scale(1.07, 0.93)', offset: 0.76 },
      { transform: 'translateY(0px) scale(1, 1)', offset: 1 },
    ],
  },
  /* The other way round, and faster, with a pop on the way out. */
  spin: {
    duration: 800,
    easing: 'cubic-bezier(.4,.5,.25,1)',
    frames: [
      { transform: 'rotate(0deg) scale(1)', offset: 0 },
      { transform: 'rotate(-40deg) scale(0.86)', offset: 0.16 },
      { transform: 'rotate(-330deg) scale(1.08)', offset: 0.74 },
      { transform: 'rotate(-360deg) scale(0.98)', offset: 0.9 },
      { transform: 'rotate(-360deg) scale(1)', offset: 1 },
    ],
  },
  /* Stretched wide and snapped back, the way a cartoon takes a hit. */
  warp: {
    duration: 720,
    easing: 'cubic-bezier(.3,.7,.3,1)',
    frames: [
      { transform: 'scale(1, 1)', offset: 0 },
      { transform: 'scale(1.38, 0.72)', offset: 0.22 },
      { transform: 'scale(0.88, 1.12)', offset: 0.5 },
      { transform: 'scale(1.06, 0.96)', offset: 0.74 },
      { transform: 'scale(1, 1)', offset: 1 },
    ],
  },
};

/** Play a move. No `fill`: it ends where it started, and a filled animation
 *  would outrank the next one and the hover tilt. */
function playP(el: HTMLElement | null, calm: boolean) {
  if (!el || calm) return;
  const move = P_MOVES[Math.floor(Math.random() * P_MOVES.length)];
  const { frames, duration, easing } = MOVES[move];
  el.animate(frames, { duration, easing });
}

/** A small hello when the pointer arrives: two short nods, not a move. */
function wiggle(el: HTMLElement | null, calm: boolean) {
  if (!el || calm) return;
  el.animate(
    [
      { transform: 'rotate(0deg)' },
      { transform: 'rotate(-7deg)', offset: 0.25 },
      { transform: 'rotate(5deg)', offset: 0.5 },
      { transform: 'rotate(-3deg)', offset: 0.72 },
      { transform: 'rotate(0deg)' },
    ],
    { duration: 420, easing: 'ease-in-out' },
  );
}

/** How far the mark gives, in pixels. Pulled, it leans and stretches toward the
 *  pointer and the further the pull the less it follows — silly putty. */
const GIVE = 44;
const give = (v: number) => GIVE * Math.tanh(v / GIVE);

const goo = (dx: number, dy: number) => {
  const kx = Math.min(0.5, Math.abs(dx) / 240);
  const ky = Math.min(0.5, Math.abs(dy) / 240);
  const sx = Math.max(0.72, 1 + kx - ky * 0.4);
  const sy = Math.max(0.72, 1 + ky - kx * 0.4);
  return `scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
};

type Drag = {
  id: number; x: number; y: number; dx: number; dy: number; gx: number; gy: number; moved: boolean;
};

export default function PMark({
  size,
  tilt = false,
  className = '',
  style,
}: {
  /** Inline size in px; the default is the brand's 44. */
  size?: number;
  /** The letter leans toward the pointer. */
  tilt?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const drag = useRef<Drag | null>(null);
  const [calm, setCalm] = useState(false);
  const [lean, setLean] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setCalm(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const down = (e: ReactPointerEvent<HTMLElement>) => {
    const node = ref.current;
    if (calm || !node) return;
    // Cancel only the animations we started; the CSS breath is held below.
    node.getAnimations().forEach((a) => {
      if (!(a as CSSAnimation).animationName) a.cancel();
    });
    node.style.animation = 'none';
    // The 180ms hover transition would tween every pulled frame and the snap.
    node.style.transition = 'none';
    try {
      node.setPointerCapture(e.pointerId);
    } catch {
      /* no capture, no harm */
    }
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, gx: 0, gy: 0, moved: false };
  };

  const move = (e: ReactPointerEvent<HTMLElement>) => {
    if (tilt) {
      const r = e.currentTarget.getBoundingClientRect();
      const px = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const py = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      setLean({ x: Math.max(-1, Math.min(1, px)) * 12, y: Math.max(-1, Math.min(1, py)) * -12 });
    }
    const d = drag.current;
    const node = ref.current;
    if (!d || !node || d.id !== e.pointerId) return;
    d.dx = e.clientX - d.x;
    d.dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(d.dx, d.dy) > 4) d.moved = true;
    if (!d.moved) return;
    d.gx = give(d.dx);
    d.gy = give(d.dy);
    node.style.transform = `translate(${d.gx}px, ${d.gy}px) ${goo(d.dx, d.dy)}`;
  };

  const release = (e: ReactPointerEvent<HTMLElement>) => {
    const d = drag.current;
    const node = ref.current;
    drag.current = null;
    if (!d || !node || d.id !== e.pointerId) return;
    // Hand the breath back before anything else.
    node.style.animation = '';
    node.style.transform = '';

    if (!d.moved) {
      node.style.transition = '';
      playP(node, calm);
      return;
    }

    // Past home, squashed thin along the pull, then a rebound the other way
    // before it settles. Three beats, not one, because goo does not land.
    const snap = node.animate(
      [
        { transform: `translate(${d.gx}px, ${d.gy}px) ${goo(d.dx, d.dy)}`, offset: 0 },
        { transform: `translate(${-d.gx * 0.14}px, ${-d.gy * 0.14}px) scale(0.92, 1.1)`, offset: 0.46 },
        { transform: `translate(${d.gx * 0.07}px, ${d.gy * 0.07}px) scale(1.09, 0.92)`, offset: 0.68 },
        { transform: 'translate(0px, 0px) scale(0.98, 1.02)', offset: 0.86 },
        { transform: 'translate(0px, 0px) scale(1, 1)', offset: 1 },
      ],
      { duration: 620, easing: 'cubic-bezier(.3,.7,.4,1)' },
    );
    void snap.finished.then(() => {
      node.style.transition = '';
    });
  };

  const sized = { ...style, ...(size ? ({ '--p-size': `${size}px` } as CSSProperties) : null) };

  return (
    <span
      ref={ref}
      role="img"
      aria-label="Presaince"
      className={`p-mark ${className}`}
      style={sized}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerEnter={() => wiggle(ref.current, calm)}
      onPointerLeave={() => tilt && setLean({ x: 0, y: 0 })}
    >
      <span
        aria-hidden="true"
        style={{
          display: 'inline-block',
          transform: tilt ? `rotateY(${lean.x}deg) rotateX(${lean.y}deg)` : undefined,
          transition: 'transform .18s ease-out',
        }}
      >
        P
      </span>
    </span>
  );
}
