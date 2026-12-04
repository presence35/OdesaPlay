import { useEffect, useState } from 'react';
import {
  canInstallFromPrompt, dismissInstallHint, installHintDismissed, isIosSafari,
  isStandalone, onInstallAvailable, promptInstall,
} from '../../utils/install';

/**
 * One line under the game's start button. Android gets a real install button
 * (Chrome's prompt); iOS gets the Share → Add to Home Screen instruction,
 * because Safari has no programmatic install. Never inside the installed app.
 */
export default function InstallHint({ lang }: { lang: string }) {
  const [show, setShow] = useState(false);
  const [ios, setIos] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isStandalone() || installHintDismissed()) return;
    const evaluate = () => {
      const canPrompt = canInstallFromPrompt();
      const apple = isIosSafari();
      setIos(apple);
      setShow(canPrompt || apple);
    };
    evaluate();
    return () => { onInstallAvailable(evaluate)(); };
  }, []);

  if (!show) return null;

  const uk = lang === 'uk';
  const close = () => { dismissInstallHint(); setShow(false); };

  return (
    <div className="mt-3 flex items-start gap-2 rounded-lg border border-slate-700/70 bg-slate-900/60 px-2.5 py-2 text-left">
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[9px] font-black uppercase tracking-[0.18em] text-cyan-300">
          {uk ? 'на весь екран' : 'full screen'}
        </p>
        <p className="mt-0.5 text-[10.5px] leading-snug text-slate-400">
          {ios
            ? (uk
              ? 'Поділитися → «На екран «Домівка»» — і гра відкриється без панелей Safari.'
              : 'Share → Add to Home Screen, and the game opens without Safari’s bars.')
            : (uk
              ? 'Додай гру на головний екран: жодних панелей браузера.'
              : 'Add it to your home screen: no browser bars.')}
        </p>
      </div>
      {!ios && (
        <button
          onClick={async () => { setBusy(true); await promptInstall(); setBusy(false); close(); }}
          disabled={busy}
          className="shrink-0 rounded-md bg-cyan-400 px-2 py-1 font-mono text-[9px] font-black uppercase tracking-widest text-slate-900 active:scale-95 disabled:opacity-50"
        >
          {busy ? '…' : (uk ? 'додати' : 'add')}
        </button>
      )}
      <button
        onClick={close}
        aria-label={uk ? 'закрити' : 'close'}
        className="shrink-0 px-1 font-mono text-[11px] font-black text-slate-500 hover:text-slate-300"
      >
        ✕
      </button>
    </div>
  );
}
