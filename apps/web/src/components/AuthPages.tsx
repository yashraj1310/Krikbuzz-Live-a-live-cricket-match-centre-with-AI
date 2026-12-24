import { useEffect, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Radio,
  ShieldCheck,
  Sparkles,
  Trophy,
  User,
} from 'lucide-react';
import { useCursorSpotlight } from '../hooks/useInteractions';
import { api, ApiError } from '../lib/api';

interface AuthPageProps {
  mode: 'login' | 'signup';
  onSubmitLogin: (email: string, password: string) => Promise<void>;
  onSubmitSignup: (email: string, password: string, name: string) => Promise<void>;
  onSwitchMode: (mode: 'login' | 'signup') => void;
  onBackToDashboard?: () => void;
}

const STADIUM_SLIDES = [
  {
    badge: 'REAL-TIME MATCH ENGINE',
    title: 'Sub-Second Ball Feed.\nZero Missed Deliveries.',
    description:
      'Every ball is persisted sequentially in PostgreSQL and streamed over WebSockets with automatic reconnect replay.',
    icon: Radio,
    metricLabel: 'Replay Integrity',
    metricValue: '100% Ordered',
  },
  {
    badge: 'GROUNDED GEMINI AI',
    title: 'Intelligent Analysis.\nStrictly Fact-Checked.',
    description:
      'Ask the Match answers questions directly from verified database scorecards while blocking hallucinated statistics.',
    icon: Sparkles,
    metricLabel: 'Hallucination Guard',
    metricValue: 'SQL Verified',
  },
  {
    badge: 'MATCH CENTRE INTERACTIVITY',
    title: 'Predict Every Over.\nCompete Live.',
    description:
      'Lock run-bucket calls before the over starts, debate in moderated fan chat, and track live rankings.',
    icon: Trophy,
    metricLabel: 'Scoring Model',
    metricValue: '10 / 3 / 0 pts',
  },
] as const;

function GoogleEmblem() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 5.04c1.64 0 3.12.56 4.28 1.66l3.2-3.2C17.53 1.7 14.95.67 12 .67 7.36.67 3.37 3.33 1.43 7.21l3.73 2.9C6.05 7.23 8.78 5.04 12 5.04z"
      />
      <path
        fill="#4285F4"
        d="M23.5 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.51-1.14 2.79-2.41 3.65l3.71 2.88c2.17-2 3.73-4.95 3.73-8.77z"
      />
      <path
        fill="#FBBC05"
        d="M5.16 14.89A7.17 7.17 0 0 1 4.78 12c0-1 .18-1.97.48-2.89L1.53 6.21A11.3 11.3 0 0 0 .33 12c0 1.84.44 3.58 1.2 5.13l3.63-2.24z"
      />
      <path
        fill="#34A853"
        d="M12 23.33c3.24 0 5.96-1.07 7.95-2.9l-3.71-2.88c-1.07.72-2.45 1.15-4.24 1.15-3.22 0-5.95-2.19-6.92-5.13l-3.73 2.9C3.31 20.67 7.36 23.33 12 23.33z"
      />
    </svg>
  );
}

export function AuthPage({
  mode,
  onSubmitLogin,
  onSubmitSignup,
  onSwitchMode,
  onBackToDashboard,
}: AuthPageProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState<boolean>(false);
  const [slideIndex, setSlideIndex] = useState(0);

  const { containerRef, onMouseMove, onMouseLeave } = useCursorSpotlight<HTMLDivElement>();
  const isSignup = mode === 'signup';
  const activeSlide = STADIUM_SLIDES[slideIndex] ?? STADIUM_SLIDES[0];
  const SlideIcon = activeSlide.icon;

  useEffect(() => {
    let cancelled = false;
    void api
      .getGoogleOAuthStatus()
      .then((res) => {
        if (!cancelled) setGoogleEnabled(res.enabled);
      })
      .catch(() => {
        if (!cancelled) setGoogleEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (isSignup && name.trim().length < 2) {
      setError('Name must be at least 2 characters.');
      return;
    }
    if (isSignup && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      if (isSignup) {
        await onSubmitSignup(email, password, name);
      } else {
        await onSubmitLogin(email, password);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to complete authentication. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-[calc(100vh-76px)] max-w-6xl items-center justify-center px-4 py-6 sm:py-10">
      <div className="grid w-full overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl lg:grid-cols-12 dark:border-slate-800 dark:bg-[#0c1424]">
        {/* Left Atmospheric Cricket Showcase Panel */}
        <section
          ref={containerRef}
          onMouseMove={onMouseMove}
          onMouseLeave={onMouseLeave}
          aria-label="Krikbuzz Stadium Platform Overview"
          className="relative flex flex-col justify-between overflow-hidden bg-gradient-to-br from-[#071a15] via-[#0b2621] to-[#08121f] p-6 text-white sm:p-8 lg:col-span-6 lg:min-h-[580px]"
        >
          <div
            aria-hidden="true"
            className="kb-spotlight-overlay pointer-events-none absolute inset-0"
          />
          <div
            aria-hidden="true"
            className="kb-pitch-grid pointer-events-none absolute inset-0 opacity-60"
          />

          {/* Architectural SVG floodlights & pitch crease lines */}
          <svg
            aria-hidden="true"
            viewBox="0 0 600 600"
            preserveAspectRatio="xMidYMid slice"
            className="pointer-events-none absolute inset-0 h-full w-full opacity-25"
          >
            <defs>
              <radialGradient id="kb-auth-beam" cx="25%" cy="15%" r="65%">
                <stop offset="0%" stopColor="#34d399" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#071a15" stopOpacity="0" />
              </radialGradient>
            </defs>
            <rect width="600" height="600" fill="url(#kb-auth-beam)" />
            <ellipse
              cx="490"
              cy="470"
              rx="280"
              ry="160"
              fill="none"
              stroke="#34d399"
              strokeOpacity="0.35"
              strokeWidth="1.5"
            />
            <line
              x1="440"
              y1="400"
              x2="440"
              y2="540"
              stroke="#f8fafc"
              strokeOpacity="0.22"
              strokeWidth="1.5"
            />
            <rect
              x="408"
              y="440"
              width="64"
              height="60"
              fill="none"
              stroke="#f8fafc"
              strokeOpacity="0.2"
              strokeWidth="1.2"
            />
            {/* Crisp red leather seam ball emblem */}
            <circle
              cx="495"
              cy="110"
              r="34"
              fill="#991b1b"
              fillOpacity="0.35"
              stroke="#fca5a5"
              strokeOpacity="0.35"
            />
            <path
              d="M472 86 C488 106, 488 118, 472 134 M518 86 C502 106, 502 118, 518 134"
              fill="none"
              stroke="#fecaca"
              strokeOpacity="0.55"
              strokeWidth="1.5"
              strokeDasharray="3 3"
            />
          </svg>

          {/* Top Bar */}
          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500 text-xs font-black text-slate-950">
                KB
              </span>
              <span className="text-sm font-black tracking-wide text-white uppercase">
                Krikbuzz Live
              </span>
            </div>

            {onBackToDashboard && (
              <button
                type="button"
                onClick={onBackToDashboard}
                className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-bold text-slate-100 transition hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-emerald-300"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Back to Dashboard
              </button>
            )}
          </div>

          {/* Interactive Feature Narrative */}
          <div className="relative z-10 my-6 space-y-5 lg:my-0">
            <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold tracking-wider text-emerald-200 uppercase">
              <SlideIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {activeSlide.badge}
            </div>

            <h2 className="whitespace-pre-line text-2xl font-black tracking-tight text-white sm:text-4xl sm:leading-[1.1]">
              {activeSlide.title}
            </h2>

            <p className="max-w-md text-sm leading-relaxed text-slate-200/90">
              {activeSlide.description}
            </p>

            <div className="inline-flex items-center gap-4 rounded-xl border border-white/15 bg-black/30 px-4 py-2.5 text-xs">
              <div>
                <span className="block text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  {activeSlide.metricLabel}
                </span>
                <span className="font-extrabold text-emerald-300">{activeSlide.metricValue}</span>
              </div>
              <div className="h-7 w-px bg-white/15" />
              <div>
                <span className="block text-[10px] font-bold tracking-wider text-slate-400 uppercase">
                  Session Guard
                </span>
                <span className="font-extrabold text-white">Argon2id + HttpOnly</span>
              </div>
            </div>
          </div>

          {/* Slide Selector Bars (inspired by clean split-auth pattern; user-driven) */}
          <div className="relative z-10 flex items-center justify-between gap-4 pt-2">
            <div className="flex items-center gap-2" role="group" aria-label="Platform highlights">
              {STADIUM_SLIDES.map((s, idx) => (
                <button
                  key={s.badge}
                  type="button"
                  onClick={() => setSlideIndex(idx)}
                  aria-label={`Highlight ${idx + 1}: ${s.badge}`}
                  aria-pressed={slideIndex === idx}
                  className={`h-1.5 rounded-full transition-all focus-visible:outline-2 focus-visible:outline-white ${
                    slideIndex === idx ? 'w-8 bg-emerald-400' : 'w-4 bg-white/30 hover:bg-white/50'
                  }`}
                />
              ))}
            </div>
            <span className="text-[11px] font-semibold text-slate-300">
              Match Intelligence Platform
            </span>
          </div>
        </section>

        {/* Right Clean Authentication Form */}
        <section className="flex flex-col justify-center p-6 sm:p-10 lg:col-span-6">
          <div className="mx-auto w-full max-w-md">
            <p className="text-xs font-extrabold tracking-wider text-emerald-700 uppercase dark:text-emerald-400">
              {isSignup ? 'Create Fan Profile' : 'Match Centre Access'}
            </p>
            <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-900 sm:text-3xl dark:text-white">
              {isSignup ? 'Create your account' : 'Sign in to Krikbuzz'}
            </h1>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              {isSignup
                ? 'Already have an account? Switch cleanly below or join in seconds.'
                : 'Access live match control, predictions, fan chat, and grounded Gemini Q&A.'}
            </p>

            {error && (
              <div
                role="alert"
                className="mt-4 rounded-xl border border-rose-500/40 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
              >
                {error}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
              {isSignup && (
                <div>
                  <label
                    htmlFor="auth-name"
                    className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                  >
                    Display Name
                  </label>
                  <div className="relative mt-1.5">
                    <User
                      className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-slate-400"
                      aria-hidden="true"
                    />
                    <input
                      id="auth-name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={60}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Rohit Sharma"
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-emerald-400"
                    />
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="auth-email"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Email Address
                </label>
                <div className="relative mt-1.5">
                  <Mail
                    className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="fan@example.com"
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pr-3 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-emerald-400"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="auth-password"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300"
                >
                  Password
                </label>
                <div className="relative mt-1.5">
                  <Lock
                    className="pointer-events-none absolute top-3.5 left-3.5 h-4 w-4 text-slate-400"
                    aria-hidden="true"
                  />
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={isSignup ? 8 : 1}
                    maxLength={128}
                    autoComplete={isSignup ? 'new-password' : 'current-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isSignup ? 'Minimum 8 characters' : 'Enter your password'}
                    className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50 py-2 pr-11 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-white dark:placeholder:text-slate-500 dark:focus:border-emerald-400"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute top-2.5 right-2.5 rounded p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="min-h-[46px] w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
              >
                {submitting
                  ? isSignup
                    ? 'Creating account...'
                    : 'Signing in...'
                  : isSignup
                    ? 'Sign Up'
                    : 'Log In'}
              </button>
            </form>

            <div className="my-5 flex items-center gap-3">
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              <span className="text-[11px] font-bold tracking-wider text-slate-400 uppercase">
                Or continue with
              </span>
              <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
            </div>

            {googleEnabled ? (
              <a
                href="/api/auth/google"
                className="flex min-h-[44px] w-full items-center justify-center gap-2.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-800 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800"
              >
                <GoogleEmblem />
                <span>Continue with Google</span>
              </a>
            ) : (
              <button
                type="button"
                disabled
                title="Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env to enable Google Sign-In"
                className="flex min-h-[44px] w-full cursor-not-allowed items-center justify-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400"
              >
                <GoogleEmblem />
                <span>Google Sign-In (Awaiting OAuth Keys)</span>
              </button>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-xs dark:border-slate-800">
              <span className="text-slate-600 dark:text-slate-400">
                {isSignup ? 'Already registered?' : 'New to Krikbuzz Live?'}{' '}
                <button
                  type="button"
                  onClick={() => onSwitchMode(isSignup ? 'login' : 'signup')}
                  className="font-bold text-emerald-700 hover:underline dark:text-emerald-400"
                >
                  {isSignup ? 'Log in' : 'Create an account'}
                </button>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                Zero-localStorage JWT
              </span>
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
