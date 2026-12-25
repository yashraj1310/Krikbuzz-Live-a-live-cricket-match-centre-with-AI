import { useState } from 'react';
import {
  Download,
  GitCompareArrows,
  LayoutGrid,
  LogOut,
  Menu,
  Moon,
  Radio,
  Shield,
  ShieldCheck,
  Sun,
  Trophy,
  User,
  Users,
  X,
} from 'lucide-react';
import type { PublicUser } from '@krikbuzz/shared';
import { usePwaInstall } from '../hooks/usePwaInstall';

interface NavbarProps {
  user: PublicUser | null;
  currentPath: string;
  resolvedTheme: 'light' | 'dark';
  onToggleTheme: () => void;
  onNavigate: (path: string) => void;
  onLogout: () => void;
}

export function Navbar({
  user,
  currentPath,
  resolvedTheme,
  onToggleTheme,
  onNavigate,
  onLogout,
}: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { canInstall, isInstalled, promptInstall } = usePwaInstall();

  const handleInstall = () => {
    setMobileOpen(false);
    void promptInstall();
  };

  const go = (path: string) => {
    setMobileOpen(false);
    onNavigate(path);
  };

  const navLinkClass = (active: boolean) =>
    `inline-flex min-h-[38px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-emerald-500 ${
      active
        ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/35 dark:text-emerald-300'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
    }`;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/90 backdrop-blur-md transition-colors dark:border-slate-700/55 dark:bg-[#141e2e]/92">
      <nav
        aria-label="Primary navigation"
        className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2.5"
      >
        <div className="flex items-center gap-2 sm:gap-4">
          <button
            type="button"
            onClick={() => go('/')}
            className="flex items-center gap-2.5 rounded-xl px-1.5 py-1 text-left focus-visible:outline-2 focus-visible:outline-emerald-500"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 font-bold text-white shadow-sm shadow-emerald-600/20 dark:text-slate-950">
              <Trophy className="h-4 w-4" aria-hidden="true" />
            </span>
            <span>
              <span className="block text-base font-extrabold tracking-tight text-slate-900 dark:text-white">
                Krikbuzz Live
              </span>
              <span className="block text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Cricket Intelligence
              </span>
            </span>
          </button>

          <div className="hidden items-center gap-1 md:flex">
            <button
              type="button"
              onClick={() => go('/')}
              className={navLinkClass(currentPath === '/')}
            >
              <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => go('/match/demo')}
              className={navLinkClass(currentPath.startsWith('/match/'))}
            >
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              Live Demo
            </button>
            <button
              type="button"
              onClick={() => go('/players')}
              className={navLinkClass(
                currentPath === '/players' || currentPath.startsWith('/players/'),
              )}
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Players
            </button>
            <button
              type="button"
              onClick={() => go('/compare')}
              className={navLinkClass(currentPath.startsWith('/compare'))}
            >
              <GitCompareArrows className="h-3.5 w-3.5" aria-hidden="true" />
              Compare
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canInstall && (
            <button
              type="button"
              onClick={handleInstall}
              aria-label="Install Krikbuzz Live app"
              className="hidden min-h-[40px] items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-700 transition hover:bg-emerald-500/20 sm:inline-flex dark:text-emerald-300"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Install App</span>
            </button>
          )}

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={resolvedTheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={resolvedTheme === 'dark' ? 'Light mode' : 'Dark mode'}
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-500 dark:border-slate-700/70 dark:bg-[#1b273b] dark:text-slate-200 dark:hover:bg-[#223149]"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="h-4 w-4 text-slate-700" aria-hidden="true" />
            )}
          </button>

          {user ? (
            <>
              {user.role === 'admin' && (
                <button
                  type="button"
                  onClick={() => go('/admin')}
                  className={`hidden min-h-[40px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition sm:inline-flex ${
                    currentPath === '/admin'
                      ? 'bg-amber-500/20 text-amber-800 ring-1 ring-amber-500/40 dark:text-amber-300'
                      : 'border border-slate-200 bg-slate-50 text-amber-700 hover:bg-slate-100 dark:border-slate-700/70 dark:bg-[#1b273b] dark:text-amber-300 dark:hover:bg-[#223149]'
                  }`}
                >
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  Admin
                </button>
              )}

              <button
                type="button"
                onClick={() => go('/account')}
                aria-label="Account and security settings"
                className={`hidden min-h-[40px] items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition sm:inline-flex ${
                  currentPath === '/account'
                    ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                    : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100 dark:border-slate-700/70 dark:bg-[#1b273b] dark:text-slate-200 dark:hover:bg-[#223149]'
                }`}
              >
                <User
                  className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                  aria-hidden="true"
                />
                <span className="max-w-[110px] truncate">{user.name}</span>
                <Shield className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onLogout();
                }}
                aria-label="Log out"
                className="hidden min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 sm:inline-flex dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                <span>Logout</span>
              </button>
            </>
          ) : (
            <div className="hidden items-center gap-2 sm:flex">
              <button
                type="button"
                onClick={() => go('/login')}
                className="min-h-[40px] rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={() => go('/signup')}
                className="min-h-[40px] rounded-xl bg-emerald-600 px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950 dark:hover:bg-emerald-400"
              >
                Sign up
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label="Toggle navigation menu"
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-slate-700 md:hidden dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </nav>

      {mobileOpen && (
        <div className="border-t border-slate-200 bg-white px-4 py-3 md:hidden dark:border-slate-800 dark:bg-[#080d19]">
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              onClick={() => go('/')}
              className={navLinkClass(currentPath === '/')}
            >
              <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              Main Dashboard
            </button>
            <button
              type="button"
              onClick={() => go('/match/demo')}
              className={navLinkClass(currentPath.startsWith('/match/'))}
            >
              <Radio className="h-4 w-4" aria-hidden="true" />
              Live Demo Match
            </button>
            <button
              type="button"
              onClick={() => go('/players')}
              className={navLinkClass(
                currentPath === '/players' || currentPath.startsWith('/players/'),
              )}
            >
              <Users className="h-4 w-4" aria-hidden="true" />
              Players &amp; Stats
            </button>
            <button
              type="button"
              onClick={() => go('/compare')}
              className={navLinkClass(currentPath.startsWith('/compare'))}
            >
              <GitCompareArrows className="h-4 w-4" aria-hidden="true" />
              Compare Players
            </button>

            {canInstall ? (
              <button
                type="button"
                onClick={handleInstall}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-sm font-bold text-emerald-700 dark:text-emerald-300"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Install Mobile App (PWA)
              </button>
            ) : !isInstalled ? (
              <p className="rounded-lg bg-slate-100/80 px-3 py-2 text-xs text-slate-600 dark:bg-slate-900/70 dark:text-slate-400">
                Mobile App (PWA): open browser menu →{' '}
                <strong className="font-semibold">Install app</strong> /{' '}
                <strong className="font-semibold">Add to Home Screen</strong>.
              </p>
            ) : null}

            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => go('/account')}
                  className={navLinkClass(currentPath === '/account')}
                >
                  <Shield className="h-4 w-4" aria-hidden="true" />
                  Account &amp; Security ({user.name})
                </button>
                {user.role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => go('/admin')}
                    className={navLinkClass(currentPath === '/admin')}
                  >
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                    Admin Control Centre
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileOpen(false);
                    onLogout();
                  }}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                  Logout
                </button>
              </>
            ) : (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => go('/login')}
                  className="min-h-[44px] rounded-xl border border-slate-300 text-sm font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-200"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => go('/signup')}
                  className="min-h-[44px] rounded-xl bg-emerald-600 text-sm font-bold text-white dark:bg-emerald-500 dark:text-slate-950"
                >
                  Sign up
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
