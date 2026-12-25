import { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, Clock, Lock, Sparkles, XCircle } from 'lucide-react';
import {
  PREDICTION_BUCKETS,
  type PredictionBucket,
  type PublicUser,
  type UserPredictionDto,
} from '@krikbuzz/shared';
import { api, ApiError } from '../lib/api';
import type { MatchSummary } from '../lib/types';

interface PredictionsPanelProps {
  match: MatchSummary;
  token: string | null;
  user: PublicUser | null;
  isOffline: boolean;
  onRequireAuth: () => void;
  onPredictionUpdated?: () => void;
}

const BUCKET_LABELS: Record<PredictionBucket, { title: string; subtitle: string }> = {
  '0-5': { title: '0 – 5 Runs', subtitle: 'Tight / defensive over' },
  '6-10': { title: '6 – 10 Runs', subtitle: 'Balanced scoring over' },
  '11+': { title: '11+ Runs', subtitle: 'Big / boundary over' },
};

function OutcomeBadge({ prediction }: { prediction: UserPredictionDto }) {
  if (prediction.status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
        <Clock className="h-3 w-3" aria-hidden="true" />
        Pending
      </span>
    );
  }
  if (prediction.outcome === 'exact') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
        Exact +{prediction.pointsAwarded ?? 10} pts
      </span>
    );
  }
  if (prediction.outcome === 'adjacent') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/20 px-2.5 py-0.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
        <Sparkles className="h-3 w-3" aria-hidden="true" />
        Close +{prediction.pointsAwarded ?? 3} pts
      </span>
    );
  }
  if (prediction.outcome === 'void') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
        Void (Innings Ended)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-700 dark:text-rose-300">
      <XCircle className="h-3 w-3" aria-hidden="true" />
      Miss (0 pts)
    </span>
  );
}

export function PredictionsPanel({
  match,
  token,
  user,
  isOffline,
  onRequireAuth,
  onPredictionUpdated,
}: PredictionsPanelProps) {
  const [predictions, setPredictions] = useState<UserPredictionDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState<PredictionBucket | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  const loadMyPredictions = useCallback(async () => {
    if (!token) {
      setPredictions([]);
      return;
    }
    setLoading(true);
    try {
      const res = await api.getMyPredictions(match.id, token);
      setPredictions(res.predictions);
    } catch (err) {
      if (err instanceof ApiError && err.status !== 401) {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  }, [match.id, token]);

  useEffect(() => {
    void loadMyPredictions();
  }, [loadMyPredictions, match.cycleNumber, match.currentInnings, match.currentOver]);

  const target = match.nextPredictableTarget;

  useEffect(() => {
    setError((prev) => (prev && /locked because the over has started/i.test(prev) ? null : prev));
  }, [target?.innings, target?.over]);
  const currentCyclePredictions = predictions.filter((p) => p.cycleNumber === match.cycleNumber);
  const existingForTarget = target
    ? currentCyclePredictions.find((p) => p.innings === target.innings && p.over === target.over)
    : undefined;

  const handlePredict = async (bucket: PredictionBucket) => {
    if (!token || !target || isOffline || submitting || existingForTarget) return;
    setSubmitting(bucket);
    setError(null);
    setSuccessNotice(null);

    try {
      const res = await api.submitPrediction(
        match.id,
        { innings: target.innings, over: target.over, bucket },
        token,
      );
      setPredictions((prev) => [res.prediction, ...prev.filter((p) => p.id !== res.prediction.id)]);
      setSuccessNotice(
        `Locked in "${bucket}" runs for Innings ${target.innings}, Over ${target.over}.`,
      );
      onPredictionUpdated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit prediction.');
      if (err instanceof ApiError && err.status === 409) {
        onPredictionUpdated?.();
      }
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div className="space-y-4">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-700/60 dark:bg-[#182233]/95">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
              <Award
                className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
              Over Run Bucket Prediction
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Predict total runs before an over starts. Exact ={' '}
              <span className="font-bold text-emerald-700 dark:text-emerald-300">10 pts</span>,
              adjacent = <span className="font-bold text-sky-700 dark:text-sky-300">3 pts</span>.
            </p>
          </div>

          {target ? (
            <span className="tabular-nums rounded-lg bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-700 ring-1 ring-emerald-500/40 dark:text-emerald-300">
              Open: Inn {target.innings} • Over {target.over}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Predictions Locked
            </span>
          )}
        </div>

        {!user ? (
          <div className="mt-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center dark:border-slate-700/60 dark:bg-[#121b28]">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Sign in as a fan to lock over predictions and climb the live leaderboard.
            </p>
            <button
              type="button"
              onClick={onRequireAuth}
              className="min-h-[40px] shrink-0 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
            >
              Log in to Predict
            </button>
          </div>
        ) : !target ? (
          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-500 dark:border-slate-700/60 dark:bg-[#121b28] dark:text-slate-300">
            No upcoming over is open for predictions right now. Predictions unlock cleanly for
            upcoming overs before their first ball is bowled.
          </div>
        ) : (
          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            {PREDICTION_BUCKETS.map((bucket) => {
              const info = BUCKET_LABELS[bucket];
              const isSelected = existingForTarget?.bucket === bucket;
              const disabled = isOffline || submitting !== null || Boolean(existingForTarget);

              return (
                <button
                  key={bucket}
                  type="button"
                  disabled={disabled}
                  onClick={() => void handlePredict(bucket)}
                  aria-pressed={isSelected}
                  className={`flex min-h-[74px] flex-col items-start justify-center rounded-xl border p-3.5 text-left transition focus-visible:outline-2 focus-visible:outline-emerald-500 ${
                    isSelected
                      ? 'border-emerald-500 bg-emerald-500/15 text-slate-900 shadow-sm dark:border-emerald-400 dark:bg-emerald-500/20 dark:text-white'
                      : disabled
                        ? 'cursor-not-allowed border-slate-200 bg-slate-50 text-slate-400 dark:border-slate-700/55 dark:bg-[#121b28] dark:text-slate-500'
                        : 'border-slate-200 bg-slate-50 text-slate-800 hover:border-emerald-500/60 hover:bg-emerald-50/40 dark:border-slate-700/60 dark:bg-[#121b28] dark:text-slate-200 dark:hover:bg-[#1d293e]'
                  }`}
                >
                  <span className="flex w-full items-center justify-between text-sm font-extrabold">
                    <span>{info.title}</span>
                    {isSelected && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
                  </span>
                  <span className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {info.subtitle}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {existingForTarget && target && (
          <p className="mt-3 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            Your prediction for Innings {target.innings}, Over {target.over} is locked in:{' '}
            <strong className="font-bold">{existingForTarget.bucket}</strong>. One prediction per
            fan per over.
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        {successNotice && (
          <div
            role="status"
            className="mt-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200"
          >
            {successNotice}
          </div>
        )}
      </section>

      {user && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-700/60 dark:bg-[#182233]/95">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            Your Predictions (Cycle #{match.cycleNumber})
          </h3>

          {loading && currentCyclePredictions.length === 0 ? (
            <div className="mt-3 space-y-2">
              <div className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
              <div className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
            </div>
          ) : currentCyclePredictions.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
              You have not placed a prediction in this cycle yet.
            </p>
          ) : (
            <div className="mt-3 space-y-2">
              {currentCyclePredictions.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/70"
                >
                  <div>
                    <p className="tabular-nums text-xs font-bold text-slate-800 dark:text-slate-100">
                      Inn {item.innings} • Over {item.over} • Pick: {item.bucket}
                    </p>
                    {item.actualRuns !== null && item.actualBucket && (
                      <p className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        Actual over score: {item.actualRuns} runs ({item.actualBucket})
                      </p>
                    )}
                  </div>
                  <OutcomeBadge prediction={item} />
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
