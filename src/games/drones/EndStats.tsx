import { useRef, useState, type PointerEvent as RPointerEvent, type KeyboardEvent as RKeyboardEvent } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { RunRecord } from './history';

type KindStat = { shots: number; hits: number; kills: number; seen: number };

export interface EndStatsData {
  wave: number; kills: number; shots: number; hits: number; leaks: number;
  combo: number; accuracy: number; seconds: number; counted: boolean; runNumber: number;
  handicap: number;
  byKind: Partial<Record<string, KindStat>>;
}

interface Props {
  stats: EndStatsData;
  runs: RunRecord[];
  recent: RunRecord[];
  artUrl: (kind: string, pack: string) => string;
  pack: string;
  labels: Record<string, string>;
  rank: number;
  t: Record<string, string>;
  selectedLevel: number;
  maxLevel: number;
  onSelectLevel: (v: number) => void;
  /** 'run' = this run, and the slider picks the retry wave.
   *  'history' = every run kept on this device, filtered by the wave reached. */
  mode?: 'run' | 'history';
  defaultOpen?: boolean;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

// Dates are the thing older stat screens never showed. dd.MM is unambiguous
// here and needs no locale data.
const fmtDate = (at: number) => {
  const d = new Date(at);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const hhmm = (seconds: number) => {
  const s = Math.max(0, Math.round(seconds));
  return s >= 3600
    ? `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
    : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const trendPoints = (values: number[], width = 300, height = 36) => values.map((v, i) => {
  const x = values.length === 1 ? width / 2 : (i / (values.length - 1)) * width;
  const y = height - 4 - clamp01(v) * (height - 8);
  return `${x.toFixed(1)},${y.toFixed(1)}`;
}).join(' ');

const FormGraph = ({ runs, label, countLabel }: { runs: RunRecord[]; label: string; countLabel: string }) => {
  const scores = runs.map(r => r.score);
  const lo = Math.min(...scores, 0), hi = Math.max(...scores, 1);
  const yOf = (v: number) => 38 - ((v - lo) / (hi - lo || 1)) * 30;
  const pts = scores.map((v, i) => {
    const x = scores.length === 1 ? 150 : (i / (scores.length - 1)) * 300;
    return `${x.toFixed(1)},${yOf(v).toFixed(1)}`;
  }).join(' ');
  const ticks = Array.from({ length: Math.min(10, scores.length) }, (_, i) =>
    scores.length === 1 ? 150 : (i / Math.max(1, Math.min(10, scores.length) - 1)) * 300);
  const first = runs[0], last = runs[runs.length - 1];
  return <div className="rounded-lg border border-slate-700/70 bg-slate-950/40 px-2 py-1.5">
    <div className="flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">
      <span>{label}</span><span>{runs.length} {countLabel}</span>
    </div>
    <svg viewBox="0 0 300 42" className="h-10 w-full" preserveAspectRatio="none" aria-hidden="true">
      {[8, 23, 38].map(y => (
        <line key={y} x1="0" y1={y} x2="300" y2={y} stroke={y === 38 ? '#334155' : '#1e293b'} strokeWidth="1" />
      ))}
      {ticks.map((x, i) => (
        <line key={i} x1={x} y1="38" x2={x} y2="34" stroke="#334155" strokeWidth="1" />
      ))}
      <polyline points={pts} fill="none" stroke="#67e8f9" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {scores.length > 0 && <circle
        cx={scores.length === 1 ? 150 : 300}
        cy={yOf(scores[scores.length - 1])}
        r="3" fill="#a5f3fc" />}
    </svg>
    <div className="flex items-center justify-between font-mono text-[9px] leading-none text-slate-300">
      <span>{first ? fmtDate(first.at) : ''}</span>
      <span>min {lo} · max {hi}</span>
      <span>{last ? fmtDate(last.at) : ''}</span>
    </div>
  </div>;
};

const HandicapCard = ({ value, history, label, trend }: {
  value: number; history: number[]; label: string; trend: string;
}) => {
  const pct = Math.round(clamp01(value) * 100);
  return <div className="rounded-lg border border-cyan-700/45 bg-cyan-950/25 px-2 py-1.5">
    <div className="flex items-baseline justify-between">
      <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-cyan-500/80">{label}</span>
      <span className="font-mono text-xl font-black leading-none tabular-nums text-cyan-200">{pct}%</span>
    </div>
    <div className="mt-1 h-1.5 w-full overflow-hidden rounded bg-slate-800">
      <div className="h-full rounded bg-cyan-400 transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
    <div className="mt-1 flex items-center justify-between font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">
      <span>{trend}</span><span>{history.length}</span>
    </div>
    <svg viewBox="0 0 300 36" className="h-8 w-full" preserveAspectRatio="none" aria-hidden="true">
      {[100, 72, 44, 32].map((y, i) => (
        <line key={y} x1="0" y1={y} x2="300" y2={y}
          stroke={y === 32 ? '#334155' : '#1e293b'} strokeWidth="1" strokeDasharray={i === 1 ? '3 4' : undefined} />
      ))}
      <polyline points={trendPoints(history)} fill="none" stroke="#22d3ee" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {history.length > 0 && <circle
        cx={history.length === 1 ? 150 : 300}
        cy={32 - clamp01(history[history.length - 1]) * 28}
        r="3" fill="#a5f3fc" />}
    </svg>
    <div className="flex items-center justify-between font-mono text-[9px] leading-none text-slate-300">
      <span>0%</span><span>50%</span><span>100%</span>
    </div>
  </div>;
};

/** Aggregates byKind across the kept runs; older records simply lack it. */
const sumKinds = (runs: RunRecord[]) => {
  const out: Record<string, KindStat> = {};
  for (const r of runs) {
    if (!r.byKind) continue;
    for (const [k, v] of Object.entries(r.byKind)) {
      if (!v) continue;
      const cur = (out[k] ||= { shots: 0, hits: 0, kills: 0, seen: 0 });
      cur.shots += v.shots; cur.hits += v.hits; cur.kills += v.kills; cur.seen += v.seen;
    }
  }
  return out;
};

export default function EndStats({
  stats, runs, recent, artUrl, pack, labels, rank, t, selectedLevel, maxLevel, onSelectLevel,
  mode = 'run', defaultOpen = false,
}: Props) {
  // Run mode starts collapsed so dying never buries the CTA under numbers.
  // History mode is the numbers, so it opens open.
  const [open, setOpen] = useState(mode === 'history' ? true : defaultOpen);
  // History has its own "wave reached" filter. It must not touch the intro's
  // wave picker, which chooses the wave you start the next run on. It opens at
  // 1, which is every run ever, and narrows as you drag right.
  const [waveView, setWaveView] = useState(1);
  const railRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef(false);
  const isHistory = mode === 'history';
  const level = isHistory ? waveView : selectedLevel;
  const setLevel = isHistory ? setWaveView : onSelectLevel;
  const levelFromX = (clientX: number) => {
    const el = railRef.current;
    if (!el) return level;
    const r = el.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width)));
    return Math.max(1, Math.min(maxLevel, Math.floor(f * 21) + 1));
  };
  const railDown = (e: RPointerEvent<HTMLDivElement>) => {
    dragRef.current = true;
    setLevel(levelFromX(e.clientX));
  };
  const railMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) setLevel(levelFromX(e.clientX));
  };
  const railUp = (e: RPointerEvent<HTMLDivElement>) => {
    dragRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };
  const railKey = (e: RKeyboardEvent<HTMLDivElement>) => {
    let next = level;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next--;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next++;
    else if (e.key === 'Home') next = 1;
    else if (e.key === 'End') next = maxLevel;
    else return;
    e.preventDefault();
    setLevel(Math.max(1, Math.min(maxLevel, next)));
  };
  const improving = runs.length >= 3
    && runs.slice(-3).every((r, i, a) => i === 0 || r.score > a[i - 1].score);
  const handicapHistory = runs.map(r => clamp01(r.handicap ?? 0));
  const handicapValue = clamp01(stats.handicap ?? 0);

  // Everything below the slider has one meaning: the wave you are looking at.
  const scope = isHistory ? runs.filter(r => r.wave >= waveView) : runs;
  const scopeKinds = isHistory ? sumKinds(scope) : stats.byKind;
  const scopeBest = scope.reduce((m, r) => Math.max(m, r.score), 0);

  const cards = isHistory ? (() => {
    const hits = scope.reduce((a, r) => a + r.hits, 0);
    const shots = scope.reduce((a, r) => a + r.shots, 0);
    const kills = scope.reduce((a, r) => a + r.kills, 0);
    const leaks = scope.reduce((a, r) => a + r.leaks, 0);
    const secs = scope.reduce((a, r) => a + r.seconds, 0);
    return [
      { label: t.statKills, value: String(kills), sub: `${scope.length} ${t.runsShort}` },
      { label: t.statAcc, value: shots ? `${Math.round((hits / shots) * 100)}%` : '—', sub: t.avgAcc },
      { label: t.statTime, value: hhmm(secs), sub: t.totalTime },
      { label: t.statLeaks, value: String(leaks), sub: t.leaksShort },
    ];
  })() : [
    { label: t.statKills, value: String(stats.kills), sub: '' },
    { label: t.statAcc, value: `${Math.min(100, Math.round(stats.accuracy * 100))}%`, sub: '' },
    { label: t.statTime, value: `${Math.floor(stats.seconds / 60)}:${String(stats.seconds % 60).padStart(2, '0')}`, sub: '' },
    { label: t.statLeaks, value: String(stats.leaks), sub: '' },
  ];
  const kinds = Object.keys(scopeKinds).filter(k => scopeKinds[k]?.seen && k in labels);
  const since = runs.length ? fmtDate(runs[0].at) : '';
  const lastEight = scope.slice(-8).reverse();
  // The newest run that recorded wave times. Pauses are already out of them,
  // so a slow wave is the game being hard, not a player taking a phone call.
  const timed = [...scope].reverse().find(r => (r.splits?.length ?? 0) > 0);
  const timedSplits = (timed?.splits ?? []).slice(0, Math.max(1, timed?.wave ?? 0));
  const timedMax = Math.max(1, ...timedSplits);
  const timedTotal = timedSplits.reduce((a, b) => a + b, 0);

  return <div className="mt-3 flex w-[min(90vw,350px)] flex-col gap-3">
    <div className="flex items-center justify-between gap-2">
      <div className="relative h-9 flex-1 touch-none select-none rounded-lg border border-slate-600 bg-slate-900/70 px-2 cursor-pointer outline-none focus-visible:border-cyan-300"
        ref={railRef} role="slider" tabIndex={0}
        aria-label={t.campaign} aria-valuemin={1} aria-valuemax={maxLevel}
        aria-valuenow={level} aria-valuetext={`Wave ${level}`}
        onPointerDown={railDown} onPointerMove={railMove}
        onPointerUp={railUp} onPointerCancel={railUp} onKeyDown={railKey}>
        <div className="absolute inset-x-2 top-1/2 flex -translate-y-1/2 items-center gap-[2px]">
          {Array.from({ length: 21 }, (_, i) => i + 1).map(n => (
            <div key={n} className={`h-2 flex-1 rounded-sm ${
              n <= level ? 'bg-yellow-400/90'
                : n <= maxLevel ? 'bg-slate-500'
                  : 'bg-slate-700/60'
            }`} />
          ))}
        </div>
        <div className="rail-thumb pointer-events-none absolute top-1/2"
          style={{ left: `calc(0.5rem + (100% - 1rem) * ${(level - 0.5) / 21})`, animation: 'none' }}>
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border-2 border-cyan-300 bg-slate-950 font-mono text-sm font-black text-cyan-200 shadow-[0_0_14px_rgba(34,211,238,0.7)]">
            {level}
          </div>
        </div>
      </div>
      {rank > 0 && <span className="whitespace-nowrap font-mono text-[11px] font-bold uppercase text-cyan-300">
        #{rank}
      </span>}
    </div>

    {isHistory && (
      <div className="flex items-baseline justify-between rounded-lg border border-slate-700/60 bg-slate-900/50 px-2 py-1">
        <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">
          {t.reachedAt} {waveView}
        </span>
        <span className="font-mono text-[10px] font-black uppercase tracking-widest text-yellow-300">
          {scope.length ? `${scope.length} · ${t.bestShort} ${scopeBest}` : t.noRunsAt}
        </span>
      </div>
    )}

    {!stats.counted && !isHistory && <div className="rounded-lg border border-amber-400/50 bg-amber-950/35 px-3 py-2 text-center font-mono text-sm font-black uppercase tracking-widest text-amber-200">{t.notCounted}</div>}
    {improving && !isHistory && <div className="text-center font-mono text-[10px] font-bold uppercase tracking-widest text-cyan-300">{t.streakRank}</div>}

    {!open ? (
      <button
        onClick={() => setOpen(true)}
        aria-expanded={false}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-700/60 bg-slate-900/60 px-2.5 py-2 text-left transition-colors active:bg-slate-800/70 hover:border-cyan-500/40"
      >
        <div className="flex flex-col">
          <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">{t.statKills}</span>
          <span className="font-mono text-xl font-black leading-none text-yellow-200 tabular-nums">{stats.kills}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-cyan-300">{t.statsMore}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-cyan-300" />
        </div>
      </button>
    ) : (
      <div className="flex flex-col gap-3">
        {isHistory && runs.length > 0 && (
          <div className="flex items-baseline justify-between font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">
            <span>{t.allTime} · {runs.length} {t.runsShort}</span>
            <span>{t.since} {since}</span>
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          {cards.map(c => <div key={c.label}
            className="flex flex-col rounded-lg border border-slate-700/60 bg-slate-900/60 px-2.5 py-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300">{c.label}</span>
            <span className="mt-0.5 font-mono text-2xl font-black leading-none text-yellow-200 tabular-nums">{c.value}</span>
            {c.sub && <span className="mt-1 font-mono text-[9px] font-bold uppercase tracking-widest text-slate-400">{c.sub}</span>}
          </div>)}
        </div>

        <HandicapCard value={handicapValue} history={handicapHistory}
          label={t.statHandicap} trend={t.assistTrend} />

        {recent.length >= 3 && <FormGraph runs={recent} label={improving ? t.streakRank : t.recentForm} countLabel={t.runsShort} />}

        {kinds.length > 0 && <div className="rounded-lg border border-slate-700/60 bg-slate-900/40 p-2">
          <div className="mb-2 flex items-baseline justify-between font-mono text-[11px] font-bold uppercase tracking-widest text-slate-300">
            <span>{t.typeAccuracy}</span>
            <span className="text-[9px] normal-case tracking-normal text-slate-400">{t.accKillsHint}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {kinds.map(k => {
              const st = scopeKinds[k]!;
              const acc = st.shots ? Math.min(100, Math.round((st.hits / st.shots) * 100)) : 0;
              return <div key={k} className="flex items-center gap-2 rounded-md bg-slate-900/60 px-1.5 py-1.5"
                title={`${labels[k] || k} · ${st.kills}/${st.seen}`}>
                <img src={artUrl(k, pack)} alt={labels[k] || k} className="h-8 w-8 shrink-0 object-contain"
                  style={k === 'basic' ? { transform: 'rotate(180deg)' } : undefined} />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex items-baseline justify-between gap-1">
                    <span className="font-mono text-base font-black leading-none text-slate-100 tabular-nums">{acc}%</span>
                    <span className="font-mono text-[10px] font-bold leading-none text-yellow-300 tabular-nums">{st.kills}</span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded bg-slate-700">
                    <div className="h-full rounded bg-cyan-300" style={{ width: `${acc}%` }} />
                  </div>
                </div>
              </div>;
            })}
          </div>
        </div>}

        {isHistory && timedSplits.length > 0 && <div className="rounded-lg border border-slate-700/60 bg-slate-900/40 p-2">
          <div className="mb-1 flex items-baseline justify-between font-mono text-[11px] font-bold uppercase tracking-widest text-slate-300">
            <span>{t.timeByWave}</span>
            <span className="text-[9px] text-slate-400">{timedTotal}s</span>
          </div>
          <div className="flex flex-col gap-1">
            {timedSplits.map((s, i) => (
              <div key={i} className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="w-8 shrink-0 text-cyan-300">{t.waveShort} {i + 1}</span>
                <div className="h-1.5 flex-1 overflow-hidden rounded bg-slate-700">
                  <div className="h-full rounded bg-amber-300" style={{ width: `${Math.round((s / timedMax) * 100)}%` }} />
                </div>
                <span className="w-9 shrink-0 text-right text-slate-200">{s}s</span>
              </div>
            ))}
          </div>
        </div>}

        {isHistory && lastEight.length > 0 && <div className="rounded-lg border border-slate-700/60 bg-slate-900/40 p-2">
          <div className="mb-1 flex items-baseline justify-between font-mono text-[11px] font-bold uppercase tracking-widest text-slate-300">
            <span>{t.recentRuns}</span>
            <span className="text-[9px] text-slate-400">{t.runsHeader}</span>
          </div>
          <div className="flex flex-col">
            {lastEight.map((r, i) => (
              <div key={`${r.at}-${i}`} className="flex items-center justify-between gap-2 border-t border-slate-800 py-1 font-mono text-[11px] tabular-nums first:border-t-0">
                <span className="w-9 shrink-0 text-slate-300">{fmtDate(r.at)}</span>
                <span className="w-10 shrink-0 text-cyan-300">{t.waveShort} {r.wave}</span>
                <span className="flex-1 text-right font-black text-yellow-300">{r.score}</span>
                <span className="w-9 shrink-0 text-right text-slate-400">{Math.round(r.accuracy * 100)}%</span>
              </div>
            ))}
          </div>
        </div>}

        <button onClick={() => setOpen(false)} aria-expanded
          className="flex items-center justify-center gap-1.5 py-1 font-mono text-[10px] font-bold uppercase tracking-widest text-slate-300 transition-colors hover:text-cyan-300">
          {t.statsLess}<ChevronUp className="h-3 w-3" />
        </button>
      </div>
    )}
  </div>;
}
