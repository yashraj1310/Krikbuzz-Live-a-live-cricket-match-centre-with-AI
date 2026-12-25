import { Activity, ArrowRight, GitCompareArrows, Users } from 'lucide-react';
import { useCursorSpotlight } from '../hooks/useInteractions';
import type { MatchSummary } from '../lib/types';

interface StadiumHeroProps {
  liveNonDemoCount: number;
  demoMatch: MatchSummary | null;
  lastSyncedAt: string | null;
  onOpenDemo: () => void;
  onExplorePlayers: () => void;
  onOpenCompare: () => void;
}

function CricketBallEmblem() {
  return (
    <svg
      viewBox="0 0 40 40"
      className="h-7 w-7 shrink-0 sm:h-9 sm:w-9"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <radialGradient id="kb-leather" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#ef4444" />
          <stop offset="65%" stopColor="#b91c1c" />
          <stop offset="100%" stopColor="#7f1d1d" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="18" fill="url(#kb-leather)" stroke="#fecaca" strokeWidth="1.5" />
      <path
        d="M11 8 C17 16, 17 24, 11 32 M29 8 C23 16, 23 24, 29 32"
        fill="none"
        stroke="#fef2f2"
        strokeWidth="1.8"
        strokeDasharray="2.5 2.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function StadiumHero({
  liveNonDemoCount,
  demoMatch,
  lastSyncedAt,
  onOpenDemo,
  onExplorePlayers,
  onOpenCompare,
}: StadiumHeroProps) {
  const { containerRef, onMouseMove, onMouseLeave } = useCursorSpotlight<HTMLElement>();
  const demoSb = demoMatch?.scoreboard ?? null;

  return (
    <section
      ref={containerRef}
      onMouseMove={onMouseMove}
      onMouseLeave={onMouseLeave}
      aria-label="Krikbuzz Live Stadium Showcase"
      className="relative overflow-hidden rounded-2xl border border-emerald-400/20 bg-gradient-to-br from-[#132c30] via-[#17263c] to-[#121c2e] p-6 text-white shadow-xl shadow-slate-950/20 sm:p-8"
    >
      <div
        aria-hidden="true"
        className="kb-spotlight-overlay pointer-events-none absolute inset-0"
      />
      <div
        aria-hidden="true"
        className="kb-pitch-grid pointer-events-none absolute inset-0 opacity-50"
      />

      {/* Crisp geometric stadium arc with zero layout shift */}
      <svg
        aria-hidden="true"
        viewBox="0 0 800 340"
        preserveAspectRatio="xMidYMid slice"
        className="pointer-events-none absolute inset-0 h-full w-full opacity-20"
      >
        <ellipse
          cx="640"
          cy="300"
          rx="320"
          ry="135"
          fill="none"
          stroke="#10b981"
          strokeWidth="1.5"
        />
        <ellipse
          cx="640"
          cy="300"
          rx="200"
          ry="82"
          fill="none"
          stroke="#f8fafc"
          strokeDasharray="6 6"
          strokeWidth="1.2"
        />
      </svg>

      <div className="relative z-10 grid gap-6 lg:grid-cols-12 lg:items-center">
        <div className="space-y-4 lg:col-span-8">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold tracking-wider uppercase">
            <span className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-emerald-200">
              <Activity className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
              Real-Time Scores &amp; AI Match Insights
            </span>
            {lastSyncedAt && (
              <span className="tabular-nums rounded-md border border-white/10 bg-black/30 px-2.5 py-1 text-slate-300">
                Synced {new Date(lastSyncedAt).toLocaleTimeString()}
              </span>
            )}
          </div>

          <h1 className="text-2xl font-black tracking-tight text-white sm:text-4xl sm:leading-[1.1]">
            The Home of{' '}
            <span className="inline-flex items-center gap-2 text-emerald-300">
              <CricketBallEmblem />
              Live
            </span>{' '}
            Cricket Intelligence
          </h1>

          <p className="max-w-2xl text-sm leading-relaxed text-slate-200/90">
            Choose an ongoing custom match, launch the continuous 24/7 demo engine with sequence
            replay, inspect ball-by-ball player analytics, or compare squads head-to-head.
          </p>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onOpenDemo}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-extrabold text-slate-950 shadow-sm transition hover:bg-emerald-400 focus-visible:outline-2 focus-visible:outline-white"
            >
              Open Live Match Centre
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onExplorePlayers}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-white/25 bg-white/10 px-4 py-2 text-sm font-bold text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-emerald-300"
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              Explore Players
            </button>

            <button
              type="button"
              onClick={onOpenCompare}
              className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg border border-white/25 bg-white/10 px-4 py-2 text-sm font-bold text-white transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-emerald-300"
            >
              <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
              Compare Players
            </button>
          </div>
        </div>

        {/* Live overview summary card */}
        <div className="rounded-xl border border-white/15 bg-white/[0.06] p-4 backdrop-blur-sm lg:col-span-4">
          <div className="flex items-center justify-between text-[11px] font-bold tracking-wider uppercase">
            <span className="text-emerald-300">Match Overview</span>
            <span className="text-slate-300">Live Engine</span>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2.5">
            <div className="rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2.5">
              <span className="block text-[10px] font-bold tracking-wider text-slate-300 uppercase">
                Custom Live Fixtures
              </span>
              <span className="tabular-nums mt-0.5 block text-xl font-black text-white">
                {liveNonDemoCount}
              </span>
            </div>
            <div className="rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2.5">
              <span className="block text-[10px] font-bold tracking-wider text-slate-300 uppercase">
                Demo Engine
              </span>
              <span className="tabular-nums mt-0.5 block text-sm font-extrabold text-emerald-300">
                {demoSb
                  ? `${demoSb.battingTeamShortName} ${demoSb.runs}/${demoSb.wickets}`
                  : 'Always On'}
              </span>
            </div>
          </div>

          <p className="mt-3 text-[11px] text-slate-300">
            Demo data stays strictly separated from custom matches and analytics.
          </p>
        </div>
      </div>
    </section>
  );
}
