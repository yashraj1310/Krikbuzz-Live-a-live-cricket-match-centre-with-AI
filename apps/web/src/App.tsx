import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LandingPage } from './components/LandingPage';
import { Navbar } from './components/Navbar';
import { PushToggleButton } from './components/PushToggleButton';
import { VoiceAskControls } from './components/VoiceAskControls';
import { useAuth } from './hooks/useAuth';
import { useTheme } from './hooks/useTheme';

const AuthPage = lazy(() =>
  import('./components/AuthPages').then((m) => ({ default: m.AuthPage })),
);
const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({ default: m.AdminDashboard })),
);
const AccountSecurityPage = lazy(() =>
  import('./components/AccountSecurityPage').then((m) => ({ default: m.AccountSecurityPage })),
);
const PlayersPage = lazy(() =>
  import('./components/PlayersPage').then((m) => ({ default: m.PlayersPage })),
);
const PlayerProfilePage = lazy(() =>
  import('./components/PlayerProfilePage').then((m) => ({ default: m.PlayerProfilePage })),
);
const PlayerComparePage = lazy(() =>
  import('./components/PlayerComparePage').then((m) => ({ default: m.PlayerComparePage })),
);
const MatchCentrePage = lazy(() =>
  import('./components/MatchCentrePage').then((m) => ({ default: m.MatchCentrePage })),
);

function RouteSkeletonFallback() {
  return (
    <main className="mx-auto max-w-6xl space-y-4 px-4 py-8">
      <div className="h-44 animate-pulse rounded-3xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
      <div className="h-64 animate-pulse rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900" />
    </main>
  );
}

function readFullLocation(): string {
  return `${window.location.pathname || '/'}${window.location.search || ''}`;
}

export function App() {
  const { token, user, initializing, login, signup, logout, clearLocalSession } = useAuth();
  const { resolvedTheme, toggleTheme } = useTheme();
  const [locationUrl, setLocationUrl] = useState<string>(readFullLocation);
  const [isOffline, setIsOffline] = useState<boolean>(
    typeof navigator !== 'undefined' && !navigator.onLine,
  );

  const navigate = useCallback((nextPath: string) => {
    const current = readFullLocation();
    if (current !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setLocationUrl(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setLocationUrl(readFullLocation());
    };
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);

    window.addEventListener('popstate', onPopState);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleLogin = useCallback(
    async (email: string, password: string) => {
      await login(email, password);
      navigate('/');
    },
    [login, navigate],
  );

  const handleSignup = useCallback(
    async (email: string, password: string, name: string) => {
      await signup(email, password, name);
      navigate('/');
    },
    [signup, navigate],
  );

  const handleLogout = useCallback(() => {
    void logout();
    if (locationUrl.startsWith('/admin') || locationUrl.startsWith('/account')) {
      navigate('/');
    }
  }, [logout, navigate, locationUrl]);

  const parsedUrl = new URL(locationUrl, 'http://localhost');
  const pathname = parsedUrl.pathname;
  const compareIds = (parsedUrl.searchParams.get('ids') ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const matchRoute = /^\/match\/([^/]+)$/.exec(pathname);
  const matchId = matchRoute?.[1] ? decodeURIComponent(matchRoute[1]) : null;

  const playerRoute = /^\/players\/([^/]+)$/.exec(pathname);
  const playerId = playerRoute?.[1] ? decodeURIComponent(playerRoute[1]) : null;

  return (
    <div className="min-h-screen bg-[#f4f6f3] text-slate-900 transition-colors duration-200 dark:bg-[#070b14] dark:text-slate-100">
      <Navbar
        user={user}
        currentPath={pathname}
        resolvedTheme={resolvedTheme}
        onToggleTheme={toggleTheme}
        onNavigate={navigate}
        onLogout={handleLogout}
      />

      <ErrorBoundary onResetRoute={() => navigate('/')}>
        {initializing ? (
          <RouteSkeletonFallback />
        ) : (
          <Suspense fallback={<RouteSkeletonFallback />}>
            {pathname === '/login' || pathname === '/signup' ? (
              <AuthPage
                mode={pathname === '/signup' ? 'signup' : 'login'}
                onSubmitLogin={handleLogin}
                onSubmitSignup={handleSignup}
                onSwitchMode={(mode) => navigate(mode === 'signup' ? '/signup' : '/login')}
                onBackToDashboard={() => navigate('/')}
              />
            ) : pathname === '/admin' ? (
              <AdminDashboard token={token} user={user} onNavigate={navigate} />
            ) : pathname === '/account' ? (
              <AccountSecurityPage
                token={token}
                user={user}
                onNavigate={navigate}
                onLoggedOut={clearLocalSession}
              />
            ) : pathname === '/players' ? (
              <PlayersPage
                onOpenPlayer={(id) => navigate(`/players/${encodeURIComponent(id)}`)}
                onComparePlayers={(ids) =>
                  navigate(`/compare?ids=${ids.map((id) => encodeURIComponent(id)).join(',')}`)
                }
              />
            ) : playerId ? (
              <PlayerProfilePage
                playerId={playerId}
                onBack={() => navigate('/players')}
                onOpenMatch={(id) => navigate(`/match/${encodeURIComponent(id)}`)}
                onCompareWith={(id) => navigate(`/compare?ids=${encodeURIComponent(id)}`)}
              />
            ) : pathname === '/compare' ? (
              <PlayerComparePage
                initialIds={compareIds}
                onOpenPlayer={(id) => navigate(`/players/${encodeURIComponent(id)}`)}
              />
            ) : matchId ? (
              <MatchCentrePage
                matchId={matchId}
                token={token}
                user={user}
                onNavigate={navigate}
                pushSlot={
                  <PushToggleButton
                    matchId={matchId}
                    token={token}
                    isOffline={isOffline}
                    onRequireAuth={() => navigate('/login')}
                  />
                }
                voiceSlot={({ onTranscript, latestAnswer, disabled }) => (
                  <VoiceAskControls
                    onTranscript={onTranscript}
                    latestAnswer={latestAnswer}
                    disabled={disabled}
                  />
                )}
              />
            ) : (
              <LandingPage
                token={token}
                user={user}
                onSelectMatch={(id) => navigate(`/match/${encodeURIComponent(id)}`)}
                onOpenPlayers={() => navigate('/players')}
                onOpenPlayer={(id) => navigate(`/players/${encodeURIComponent(id)}`)}
                onOpenCompare={() => navigate('/compare')}
                onOpenAccount={() => navigate('/account')}
                onOpenAdmin={() => navigate('/admin')}
                onRequireAuth={() => navigate('/login')}
              />
            )}
          </Suspense>
        )}
      </ErrorBoundary>
    </div>
  );
}
