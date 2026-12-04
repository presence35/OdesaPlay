import { motion } from 'motion/react';
import { QRCodeCanvas } from 'qrcode.react';
import { Share2, Copy, Check, Download, Play, Loader2 } from 'lucide-react';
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
  shareInitials?: string;
  shareNote?: string;
  details?: ReactNode;
  brandInHeader?: boolean;
  wideFooter?: boolean;
  /** Nobody pressed play for a while: the CTA starts asking for the tap. */
  flashCta?: boolean;
  /** Ukrainian-flag primary action: the site's own games ask again in flag colours. */
  flagCta?: boolean;
  /** The action has been pressed and the next screen is still building. */
  busy?: boolean;
}

const wrap = (ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number) => {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = word; }
    else line = next;
    if (lines.length === maxLines) break;
  }
  if (line && lines.length < maxLines) lines.push(line);
  return lines;
};

// Draw the whole card ourselves so the QR is never lost to html2canvas.
const composeCard = async (opts: {
  score: number; wave?: number; text?: string; url?: string;
  imageSrc?: string; qr: HTMLCanvasElement | null;
  initials?: string; note?: string;
}): Promise<string> => {
  const W = 560, H = 860, PAD = 32;
  const c = document.createElement('canvas');
  c.width = W * 2; c.height = H * 2;
  const ctx = c.getContext('2d')!;
  ctx.scale(2, 2);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#0f1b2d'); bg.addColorStop(1, '#070d17');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  ctx.fillStyle = '#e2e8f0'; ctx.font = '900 28px monospace';
  ctx.fillText('ODESAPLAY · RETRO РУС', W / 2, 48);
  if (opts.initials) {
    ctx.fillStyle = '#facc15'; ctx.font = '900 20px monospace';
    ctx.fillText(`#${opts.initials}`, W - 62, 48);
  }

  // Crop the poster to a wide banner — the full portrait reads as a thin strip.
  if (opts.imageSrc) {
    const img = new Image();
    img.src = opts.imageSrc;
    await new Promise<void>(resolve => {
      if (img.complete) return resolve();
      img.onload = () => resolve(); img.onerror = () => resolve();
    });
    if (img.width) {
      const dw = W - PAD * 2, dh = 240;
      const sh = Math.min(img.height, img.width * dh / dw);
      const sy = (img.height - sh) / 2;
      ctx.save();
      ctx.beginPath(); ctx.roundRect(PAD, 82, dw, dh, 12); ctx.clip();
      ctx.drawImage(img, 0, sy, img.width, sh, PAD, 82, dw, dh);
      ctx.restore();
      ctx.strokeStyle = '#22d3ee'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.roundRect(PAD, 82, dw, dh, 12); ctx.stroke();
    }
  }

  ctx.fillStyle = '#94a3b8'; ctx.font = '700 16px monospace';
  ctx.fillText('SCORE', W / 2, 362);
  ctx.fillStyle = '#f8fafc'; ctx.font = '900 92px monospace';
  ctx.fillText(String(opts.score), W / 2, 420);
  if (opts.wave != null) {
    ctx.fillStyle = '#67e8f9'; ctx.font = '800 30px monospace';
    ctx.fillText(`WAVE ${opts.wave}`, W / 2, 474);
  }

  let textY = 524;
  if (opts.note) {
    ctx.fillStyle = '#67e8f9'; ctx.font = '800 18px monospace';
    ctx.fillText(opts.note, W / 2, 510);
    textY = 550;
  }
  ctx.fillStyle = '#cbd5e1'; ctx.font = '20px monospace';
  wrap(ctx, opts.text || '', W - PAD * 2, 2).forEach((l, i) => ctx.fillText(l, W / 2, textY + i * 27));

  const qr = opts.qr;
  if (qr && qr.width) {
    const s = 176, x = (W - s) / 2, y = 600;
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.roundRect(x, y, s, s, 10); ctx.fill();
    ctx.drawImage(qr, x + 12, y + 12, s - 24, s - 24);
  }

  if (opts.url) {
    ctx.fillStyle = '#94a3b8'; ctx.font = '15px monospace';
    wrap(ctx, opts.url, W - PAD * 2, 2).forEach((l, i) => ctx.fillText(l, W / 2, 806 + i * 20));
  }
  ctx.fillStyle = '#64748b'; ctx.font = '14px monospace';
  ctx.fillText('Made by Presaince', W / 2, 840);
  return c.toDataURL('image/png');
};

export default function GameEndScreen({ score, won, imageSrc, title, subtitle, onPlayAgain, onQuit, t, children, details, brandInHeader, wideFooter, secondaryLabel, onSecondary, footer, scoreSuffix, scoreLabel, shareText, shareUrl, shareImageSrc, shareWave, shareInitials, shareNote, flashCta, flagCta, busy }: GameEndScreenProps) {
  const isWin = won;
  const [ready, setReady] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [sharePng, setSharePng] = useState('');
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const qrRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const t = setTimeout(() => setReady(true), 700);
    return () => clearTimeout(t);
  }, []);

  // Draw the PNG once, the first time the share button opens. The QR canvas is
  // already mounted off-screen, so it can be composited directly.
  useEffect(() => {
    if (!shareOpen || sharePng) return;
    let alive = true;
    setGenerating(true);
    composeCard({
      score, wave: shareWave, text: shareText, url: shareUrl,
      imageSrc: shareImageSrc, qr: qrRef.current, initials: shareInitials, note: shareNote,
    }).then(png => {
      if (alive) setSharePng(png);
    }).finally(() => { if (alive) setGenerating(false); });
    return () => { alive = false; };
  }, [shareOpen, sharePng, score, shareWave, shareText, shareUrl, shareImageSrc, shareInitials, shareNote]);

  const copyLink = async () => {
    try { await navigator.clipboard.writeText(`${shareText || ''} ${shareUrl || ''}`.trim()); } catch {}
    setCopied(true);
    setTimeout(() => { setCopied(false); setShareOpen(false); }, 700);
  };

  const savePng = () => {
    if (!sharePng) return;
    const a = document.createElement('a');
    a.href = sharePng;
    a.download = `odesaplay-${score}-w${shareWave ?? 0}.png`;
    a.click();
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
      } flex flex-col items-center overflow-hidden text-center text-[var(--text-primary)]`}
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
      <div className="relative z-10 flex min-h-0 w-full flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-6 pb-2 pt-6 landscape:px-3 landscape:pt-3">
        {(isWin ? title.win : title.lose) && (
          // Mono, black, spaced: the same voice as the HUD. The old rounded sans
          // next to the flag's yellow blocks read as two different posters.
          <h2 className={`mb-2 font-mono text-3xl font-black uppercase tracking-[0.16em] sm:text-5xl landscape:mb-1 landscape:text-2xl ${
            isWin ? 'text-[var(--text-primary)] drop-shadow-[0_6px_6px_rgba(0,0,0,0.4)]' : 'text-[var(--text-error)] drop-shadow-lg'
          }`}>
            {isWin ? title.win : title.lose}
          </h2>
        )}
        {subtitle && <p className="mb-4 landscape:mb-2 mx-auto max-w-sm font-mono text-[11px] uppercase tracking-[0.12em] opacity-80 text-[var(--text-muted)]">{subtitle}</p>}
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
        {/* The run's one action, in the middle of the screen and lit: blue over
            yellow, the same flag treatment as the intro, so ending a run reads
            as the game asking again rather than a bar to dismiss. */}
        <button
          onClick={onPlayAgain}
          disabled={busy}
          aria-busy={busy}
          className={`group relative mx-auto mt-4 flex w-full max-w-[340px] shrink-0 items-center justify-center overflow-hidden rounded-xl px-6 py-3.5 text-lg font-black uppercase tracking-wide transition-transform hover:scale-[1.02] active:scale-95 disabled:cursor-wait disabled:hover:scale-100 landscape:py-2 landscape:text-base ${
            flagCta
              ? `border-2 border-[#0057b7]/70 hover:border-[#FFDD00]/80 ${flashCta && !busy ? 'defend-flash' : 'defend-glow'}`
              : `bg-[var(--btn-primary-bg)] text-[var(--btn-primary-text)] shadow-2xl hover:brightness-110 ${flashCta && !busy ? 'cta-flash' : ''}`
          }`}
        >
          {flagCta && (
            <span className="absolute inset-0 z-0 flex flex-col" aria-hidden="true">
              <span className="bg-[#0057b7]" style={{ flex: '1 1 55%' }} />
              <span className="bg-[#FFDD00]" style={{ flex: '1 1 45%' }} />
            </span>
          )}
          <span className={`relative z-10 flex items-center justify-center gap-3 ${flagCta ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]' : ''}`}>
            {busy
              ? <Loader2 className="h-6 w-6 animate-spin" />
              : flagCta && <Play className="h-6 w-6 fill-current" />}
            <span>{t.playAgain}</span>
          </span>
        </button>
        {/* Stats sit under the action, not over it: the CTA is the only thing
            that should compete for the tap here. */}
        {details && <div className="mt-3 flex w-full flex-col items-center">{details}</div>}
        {shareText && (
          <div className="relative mt-3 flex w-full flex-col items-end pr-1">
            <button onClick={() => setShareOpen(v => !v)}
              aria-label="Share score" className="p-2 rounded-full border border-[var(--border-accent)] text-[var(--text-accent)] hover:bg-[var(--accent-subtle-bg)]">
              <Share2 className="w-5 h-5" />
            </button>
            {shareOpen && (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
                className="absolute bottom-full right-0 z-[120] mb-2 flex w-[268px] flex-col items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] p-3 shadow-2xl">
                {sharePng ? (
                  <img src={sharePng} alt="Share card" className="w-full max-h-[42vh] rounded-lg object-contain" />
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
                  <button onClick={savePng} disabled={!sharePng} aria-label="Save image"
                    className="flex items-center justify-center rounded-md border border-[var(--border-default)] px-2 py-1.5 text-[var(--text-muted)] disabled:opacity-40">
                    <Download className="w-3.5 h-3.5" />
                  </button>
                </div>
              </motion.div>
            )}
          </div>
        )}
        </div>
        {/* Footer keeps the way out and the credit; the run's action is in the
            middle now. */}
        <div className="relative z-20 shrink-0 border-t border-white/10 bg-black/25 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-sm">
          <div className="flex items-center justify-center gap-5">
            {secondaryLabel && onSecondary && (
              <button
                onClick={onSecondary}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)] text-xs font-bold uppercase tracking-widest transition-colors"
              >
                {secondaryLabel}
              </button>
            )}
            {onQuit && (
              <button
                onClick={onQuit}
                className="text-[var(--text-error)]/60 hover:text-[var(--text-error)] text-xs font-bold uppercase tracking-widest transition-colors"
              >
                {t.quit || 'Quit'}
              </button>
            )}
          </div>
          {footer && wideFooter && <div className="mt-2 flex justify-center">{footer}</div>}
          {brandInHeader && (
            <a href="https://odesaplay.com.ua/other_apps/portfolio/" target="_blank" rel="noopener noreferrer"
              aria-label="Open Presaince portfolio"
              className="mt-1.5 flex items-baseline justify-center gap-1 whitespace-nowrap leading-none text-[9px] font-bold uppercase tracking-widest text-slate-400">
              <span>Made by</span>
              <span className="brand-gradient brand-glow text-base font-extrabold tracking-tight normal-case leading-none">Presaince</span>
            </a>
          )}
        </div>
      </div>
      {footer && !wideFooter && <div className="absolute bottom-2 left-3 z-10 max-w-[70%]">{footer}</div>}
      {!brandInHeader && (
        <a href="https://odesaplay.com.ua/other_apps/portfolio/" target="_blank" rel="noopener noreferrer"
          aria-label="Open Presaince portfolio"
          className="absolute bottom-2 right-3 z-10 flex items-baseline gap-1 whitespace-nowrap leading-none text-[9px] font-bold uppercase tracking-widest text-slate-400">
          <span>Made by</span>
          <span className="brand-gradient brand-glow text-lg font-extrabold tracking-tight normal-case leading-none">Presaince</span>
        </a>
      )}

      {/* Off-screen QR source for the composed PNG. */}
      <div style={{ position: 'fixed', left: -10000, top: 0 }} aria-hidden="true">
        <QRCodeCanvas ref={qrRef} value={shareUrl || shareText || ''} size={176} level="M" />
      </div>
    </motion.div>
  );
}
