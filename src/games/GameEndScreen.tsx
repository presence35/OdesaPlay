import { motion } from 'motion/react';
import { QRCodeCanvas } from 'qrcode.react';
import { Share2, Copy, Check } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';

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
  scoreLabel?: string;
  shareText?: string;
  shareUrl?: string;
  shareImageSrc?: string;
  shareWave?: number;
}

export default function GameEndScreen({ score, won, imageSrc, title, subtitle, onPlayAgain, onQuit, t, children, secondaryLabel, onSecondary, footer, scoreSuffix, scoreLabel, shareText, shareUrl, shareImageSrc, shareWave }: GameEndScreenProps) {
  const isWin = won;
  const [ready, setReady] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharePng, setSharePng] = useState('');
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 700);
    return () => clearTimeout(t);
  }, []);

  // Rasterise the composed card the first time the share button opens.
  useEffect(() => {
    if (!shareOpen || sharePng || !cardRef.current) return;
    let alive = true;
    setGenerating(true);
    const render = async () => {
      try {
        const { default: html2canvas } = await import('html2canvas');
        const c = await html2canvas(cardRef.current!, { backgroundColor: '#0b1220', scale: 2, useCORS: true });
        if (alive) setSharePng(c.toDataURL('image/png'));
      } catch {} finally { if (alive) setGenerating(false); }
    };
    const img = cardRef.current.querySelector('img');
    if (img && !img.complete) img.onload = render; else render();
    return () => { alive = false; };
  }, [shareOpen, sharePng]);

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(`${shareText || ''} ${shareUrl || ''}`.trim()); } catch {}
    setCopied(true);
    setTimeout(() => { setCopied(false); setShareOpen(false); }, 700);
  };

  const shareImage = async () => {
    if (!sharePng) return;
    try {
      const blob = await (await fetch(sharePng)).blob();
      const file = new File([blob], 'odesaplay-score.png', { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: shareText, title: 'OdesaPlay' });
      } else {
        try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]); }
        catch { await navigator.clipboard.writeText(`${shareText || ''} ${shareUrl || ''}`.trim()); }
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }
      setShareOpen(false);
    } catch {}
  };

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
            {scoreLabel && (
              <div className="mb-0.5 font-mono text-[8px] font-bold uppercase tracking-widest text-slate-400">{scoreLabel}</div>
            )}
            <div className="flex items-baseline justify-center gap-3 whitespace-nowrap">
              <span className="text-6xl landscape:text-4xl font-black tabular-nums text-[var(--text-primary)]">{score}</span>
              {scoreSuffix && <span className="text-xl landscape:text-base font-mono font-black tracking-widest text-cyan-300">{scoreSuffix}</span>}
            </div>
            {children}
          </div>
        </div>
        {shareText && (
          <div className="relative mt-4 flex flex-col items-center">
            <button onClick={() => setShareOpen(v => !v)}
              aria-label="Share score" className="p-2 rounded-full border border-[var(--border-accent)] text-[var(--text-accent)] hover:bg-[var(--accent-subtle-bg)]">
              <Share2 className="w-5 h-5" />
            </button>
            {shareOpen && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                className="absolute bottom-full left-1/2 z-[120] mb-2 flex w-[240px] -translate-x-1/2 flex-col items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-3 shadow-2xl">
                {sharePng ? (
                  <img src={sharePng} alt="Share card" className="w-full rounded-lg" />
                ) : (
                  <div className="flex h-40 w-full items-center justify-center font-mono text-[10px] uppercase tracking-widest text-[var(--text-muted)]">
                    {generating ? 'Building card…' : 'Preparing…'}
                  </div>
                )}
                <div className="flex w-full gap-2">
                  <button onClick={shareImage} disabled={!sharePng}
                    className="flex flex-1 items-center justify-center gap-1 rounded-md bg-[var(--btn-primary-bg)] px-2 py-1.5 text-[9px] font-black uppercase tracking-widest text-[var(--btn-primary-text)] disabled:opacity-40">
                    <Share2 className="w-3 h-3" /> Share
                  </button>
                  <button onClick={copyLink}
                    className="flex flex-1 items-center justify-center gap-1 rounded-md border border-[var(--border-default)] px-2 py-1.5 text-[9px] font-black uppercase tracking-widest text-[var(--text-muted)]">
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />} {copied ? 'copied' : 'copy link'}
                  </button>
                </div>
              </motion.div>
            )}
          </div>
        )}
        <div className="mt-6 flex flex-col items-center gap-2 landscape:gap-1 landscape:mt-3">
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
      {/* Promo left, brand pinned to the very bottom right corner. */}
      {footer && <div className="absolute bottom-2 left-3 z-10 max-w-[70%]">{footer}</div>}
      <a href="https://odesaplay.com.ua/other_apps/portfolio/" target="_blank" rel="noopener noreferrer"
        aria-label="Open Presaince portfolio"
        className="absolute bottom-2 right-3 z-10 flex items-baseline gap-1 whitespace-nowrap leading-none text-[9px] font-bold uppercase tracking-widest text-slate-400">
        <span>Made by</span>
        <span className="brand-gradient brand-glow text-lg font-extrabold tracking-tight normal-case leading-none">Presaince</span>
      </a>

      {/* Hidden source for the PNG share card. */}
      <div ref={cardRef} style={{ position: 'fixed', left: -10000, top: 0, width: 540, padding: 28, background: '#0b1220', color: '#fff', fontFamily: 'monospace', textAlign: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: 2 }}>ODESAPLAY · RETRO РУС</div>
        {shareImageSrc && <img src={shareImageSrc} alt="" style={{ width: '100%', maxHeight: 360, objectFit: 'contain', margin: '16px 0' }} />}
        <div style={{ fontSize: 12, opacity: 0.7, letterSpacing: 3 }}>{scoreLabel || 'SCORE'}</div>
        <div style={{ fontSize: 76, fontWeight: 900, lineHeight: 1 }}>{score}</div>
        {shareWave != null && <div style={{ fontSize: 20, color: '#67e8f9', fontWeight: 800, marginTop: 6 }}>WAVE {shareWave}</div>}
        <div style={{ fontSize: 15, margin: '14px 0', lineHeight: 1.4 }}>{shareText}</div>
        <div style={{ background: '#fff', padding: 8, display: 'inline-block', borderRadius: 8 }}>
          <QRCodeCanvas value={shareUrl || shareText || ''} size={140} />
        </div>
        <div style={{ fontSize: 11, marginTop: 12, opacity: 0.8, wordBreak: 'break-all' }}>{shareUrl}</div>
        <div style={{ fontSize: 11, marginTop: 16, opacity: 0.6 }}>Made by Presaince</div>
      </div>
    </motion.div>
  );
}
