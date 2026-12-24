import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Download, Laptop, LogOut, Shield, ShieldAlert, Trash2 } from 'lucide-react';
import type { PublicUser, UserSessionDto } from '@krikbuzz/shared';
import { api } from '../lib/api';
import type { AuthProfileMeta } from '../lib/types';

interface AccountSecurityPageProps {
  token: string | null;
  user: PublicUser | null;
  onNavigate: (path: string) => void;
  onLoggedOut: () => void;
}

export function AccountSecurityPage({
  token,
  user,
  onNavigate,
  onLoggedOut,
}: AccountSecurityPageProps) {
  const [sessions, setSessions] = useState<UserSessionDto[]>([]);
  const [authMeta, setAuthMeta] = useState<AuthProfileMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [meRes, sessRes] = await Promise.all([api.me(token), api.getSessions(token)]);
      setAuthMeta(meRes.authProfile ?? null);
      setSessions(sessRes.sessions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load security details');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!token || !user) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12 text-center">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <Shield className="mx-auto h-8 w-8 text-emerald-500" />
          <h1 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
            Sign in to view Account &amp; Security
          </h1>
          <button
            type="button"
            onClick={() => onNavigate('/login')}
            className="mt-4 min-h-[42px] rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white"
          >
            Log in
          </button>
        </div>
      </main>
    );
  }

  const handleRevoke = async (sessionId: string) => {
    setError(null);
    try {
      await api.revokeSession(sessionId, token);
      setNotice('Device session revoked cleanly.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke session');
    }
  };

  const handleLogoutAll = async () => {
    setError(null);
    try {
      await api.logoutAll(token);
      onLoggedOut();
      onNavigate('/login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke all sessions');
    }
  };

  const handleExport = async () => {
    setError(null);
    try {
      const data = await api.exportMyData(token);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `krikbuzz-data-${user.id.slice(0, 8)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Personal data export downloaded.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to export data');
    }
  };

  const handleDeleteAccount = async (e: FormEvent) => {
    e.preventDefault();
    if (deleteConfirm !== 'DELETE') return;
    setDeleting(true);
    setError(null);
    try {
      await api.deleteAccount(
        {
          confirm: 'DELETE',
          ...(deletePassword ? { password: deletePassword } : {}),
        },
        token,
      );
      onLoggedOut();
      onNavigate('/');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete account');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 sm:py-8">
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <h1 className="flex items-center gap-2 text-2xl font-black text-slate-900 dark:text-white">
          <Shield className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          Account Security &amp; Privacy
        </h1>
        <p className="mt-1 text-xs text-slate-600 sm:text-sm dark:text-slate-400">
          Sessions use short-lived in-memory access tokens paired with HttpOnly refresh token
          rotation and automatic reuse-breach detection.
        </p>

        <div className="mt-5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <span className="text-[11px] uppercase text-slate-500">Account</span>
            <p className="mt-1 truncate text-sm font-bold text-slate-900 dark:text-white">
              {user.email}
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400">Role: {user.role}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <span className="text-[11px] uppercase text-slate-500">Sign-In Methods</span>
            <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200">
              Password: {authMeta?.hasPassword ? 'Configured' : 'OAuth-only'}
            </p>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Google OAuth: {authMeta?.googleLinked ? 'Linked' : 'Not linked'}
            </p>
          </div>
          <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
            <div>
              <span className="text-[11px] uppercase text-slate-500">Data Portability</span>
              <p className="mt-1 text-xs text-slate-700 dark:text-slate-300">Download JSON copy</p>
            </div>
            <button
              type="button"
              onClick={() => void handleExport()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-700 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          {notice}
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Laptop className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            Active Devices ({sessions.length})
          </h2>

          <button
            type="button"
            onClick={() => void handleLogoutAll()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-rose-300 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-500/40 dark:bg-rose-950/30 dark:text-rose-300"
          >
            <LogOut className="h-3.5 w-3.5" />
            Revoke All Sessions
          </button>
        </div>

        {loading ? (
          <div className="mt-3 h-24 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800" />
        ) : (
          <div className="mt-3 space-y-2">
            {sessions.map((sess) => (
              <div
                key={sess.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-950/70"
              >
                <div>
                  <p className="font-bold text-slate-900 dark:text-white">
                    {sess.deviceLabel}
                    {sess.isCurrent && (
                      <span className="ml-2 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                        This Device
                      </span>
                    )}
                  </p>
                  <p className="tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    IP {sess.ipAddress} • Last seen {new Date(sess.lastSeenAt).toLocaleString()}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleRevoke(sess.id)}
                  className="min-h-[34px] rounded-lg border border-slate-300 px-3 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Revoke
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {user.role !== 'admin' && (
        <section className="rounded-2xl border border-rose-300/70 bg-rose-50/50 p-5 dark:border-rose-500/30 dark:bg-rose-950/20">
          <h2 className="flex items-center gap-2 text-base font-bold text-rose-800 dark:text-rose-300">
            <ShieldAlert className="h-4 w-4" />
            Delete Account &amp; Erase Data
          </h2>
          <p className="mt-1 text-xs text-rose-700 dark:text-rose-200/80">
            Permanently deletes your user record, active sessions, predictions, and chat messages.
          </p>

          <form
            onSubmit={(e) => void handleDeleteAccount(e)}
            className="mt-4 grid gap-3 sm:grid-cols-3"
          >
            <input
              type="text"
              value={deleteConfirm}
              onChange={(e) => setDeleteConfirm(e.target.value)}
              placeholder="Type DELETE"
              aria-label="Type DELETE to confirm account deletion"
              className="min-h-[42px] rounded-xl border border-rose-300 bg-white px-3 text-sm text-slate-900 dark:border-rose-500/40 dark:bg-slate-950 dark:text-white"
            />
            {authMeta?.hasPassword && (
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Current password"
                aria-label="Current password to confirm deletion"
                className="min-h-[42px] rounded-xl border border-rose-300 bg-white px-3 text-sm text-slate-900 dark:border-rose-500/40 dark:bg-slate-950 dark:text-white"
              />
            )}
            <button
              type="submit"
              disabled={deleting || deleteConfirm !== 'DELETE'}
              className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              {deleting ? 'Deleting...' : 'Delete Account'}
            </button>
          </form>
        </section>
      )}
    </main>
  );
}
