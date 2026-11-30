import { motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';

interface GameEndScreenProps {
  score: number;
  won?: boolean;
  imageSrc?: string;
  title: { win: string; lose: string };
  subtitle?: string;
  onPlayAgain: () => void;
  onQuit?: () => void;
  t: { playAgain: string; tryAgain: string; quit?: string };
  children?: ReactNode;
  secondaryLabel?: string;
  onSecondary?: () => void;
  footer?: ReactNode;
  scoreSuffix?: ReactNode;
}

export default function GameEndScreen({ score, won, imageSrc, title, subtitle, onPlayAgain, onQuit, t, children, secondaryLabel, onSecondary, footer, scoreSuffix }: GameEndScreenProps) {
  const isWin = won;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 700);
    return () => clearTimeout(t);
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.7, ease: 'easeOut' }}
      style={{ pointerEvents: ready ? 'auto' : 'none' }}
      className={`absolute inset-0 z-[100] ${
        isWin
          ? 'bg-gradient-to-b from-[var(--accent-bg)] via-[var(--accent-bg)] to-[var(--bg-secondary)]'
          : 'bg-[var(--bg-primary)]'
      } flex flex-col items-center justify-center p-6 landscape:p-3 text-center text-[var(--text-primary)]`}
    >
      {isWin && (
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          <div className="absolute top-0 left-1/4 w-32 h-32 bg-[var(--accent-bg)]/30 rounded-full blur-3xl animate-pulse" />
          <div className="absolute bottom-1/4 right-1/4 w-40 h-40 bg-[var(--accent-bg)]/20 rounded-full blur-3xl animate-pulse" style={{ animationDelay: '0.5s' }} />
          {[...Array(10)].map((_, i) => (
            <motion.div
              key={i}
              className="absolute w-3 h-3 bg-[var(--accent-bg)] rounded-full"
              initial={{ x: Math.random() * window.innerWidth, y: -20, opacity: 1 }}
              animate={{ y: window.innerHeight + 20, opacity: 0 }}
              transition={{ duration: 2 + Math.random() * 2, repeat: Infinity, delay: Math.random() * 2 }}
            />
          ))}
        </div>
      )}
      <div className="relative z-10 flex flex-col items-center">
        {(isWin ? title.win : title.lose) && (
          <h2 className={`text-4xl sm:text-6xl font-black mb-2 landscape:text-3xl landscape:mb-1 ${
            isWin ? 'text-[var(--text-primary)] drop-shadow-[0_6px_6px_rgba(0,0,0,0.4)]' : 'text-[var(--text-error)] drop-shadow-lg'
          }`}>
            {isWin ? title.win : title.lose}
          </h2>
        )}
        {subtitle && <p className="mb-4 landscape:mb-2 mx-auto opacity-80 max-w-sm text-base landscape:text-sm text-[var(--text-muted)]">{subtitle}</p>}
        <div className="flex gap-6 sm:gap-10 mb-4 landscape:mb-3 bg-[var(--bg-overlay)] px-6 py-4 landscape:px-5 landscape:py-2 rounded-2xl backdrop-blur-md border border-[var(--border-default)] items-center justify-center shadow-2xl">
          <div className="flex flex-col items-center">
            {imageSrc && (
              <img src={imageSrc} className="w-14 h-14 landscape:w-10 landscape:h-10 object-contain mb-1 drop-shadow-xl" alt="" />
            )}
            <div className="flex items-baseline justify-center gap-3 whitespace-nowrap">
              <span className="text-6xl landscape:text-4xl font-black tabular-nums text-[var(--text-primary)]">{score}</span>
              {scoreSuffix && <span className="text-xl landscape:text-base font-mono font-black tracking-widest text-cyan-300">{scoreSuffix}</span>}
            </div>
            {children}
          </div>
        </div>
        <div className="flex flex-col items-center gap-2 landscape:gap-1">
          <button
            onClick={onPlayAgain}
            className={`px-8 py-3 rounded-2xl font-black text-xl landscape:px-5 landscape:py-2 landscape:text-base transition-[transform,shadow,filter] duration-200 active:scale-95 shadow-2xl hover:scale-105 transform-gpu bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] hover:brightness-110`}
          >
            {t.playAgain}
          </button>
          {secondaryLabel && onSecondary && (
            <button
              onClick={onSecondary}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-sm landscape:text-xs font-bold uppercase tracking-widest transition-colors"
            >
              {secondaryLabel}
            </button>
          )}
          {onQuit && (
            <button
              onClick={onQuit}
              className="text-[var(--text-error)]/60 hover:text-[var(--text-error)] text-xs font-bold uppercase tracking-widest transition-colors mt-1 landscape:mt-0"
            >
              {t.quit || 'Quit'}
            </button>
          )}
        </div>
      </div>
      {/* Promo and brand sit at the very bottom, separated from the game card. */}
      <div className="relative z-10 mt-auto flex w-full max-w-sm flex-wrap items-center justify-center gap-x-3 gap-y-2 pt-6 landscape:pt-3">
        {footer}
        <a href="https://odesaplay.com.ua/other_apps/portfolio/" target="_blank" rel="noopener noreferrer"
          aria-label="Open Presaince portfolio"
          className="flex items-center justify-center gap-1 whitespace-nowrap text-[9px] font-bold uppercase tracking-widest text-slate-400">
          <span>Made by</span>
          <span className="brand-gradient brand-glow text-lg font-extrabold tracking-tight normal-case">Presaince</span>
        </a>
      </div>
    </motion.div>
  );
}
