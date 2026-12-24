import { useCallback, useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { api } from '../lib/api';
import { registerServiceWorker } from '../lib/registerSw';

interface PushToggleButtonProps {
  matchId: string;
  token: string | null;
  isOffline: boolean;
  onRequireAuth: () => void;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i++) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

function isPushSupportedInBrowser(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function PushToggleButton({
  matchId,
  token,
  isOffline,
  onRequireAuth,
}: PushToggleButtonProps) {
  const [supported] = useState<boolean>(isPushSupportedInBrowser);
  const [serverEnabled, setServerEnabled] = useState<boolean>(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [subscribedEndpoint, setSubscribedEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [notice, setNotice] = useState<string | null>(null);

  const syncState = useCallback(async () => {
    if (!supported) return;
    try {
      const keyRes = await api.getVapidPublicKey();
      setServerEnabled(keyRes.enabled && Boolean(keyRes.publicKey));
      setPublicKey(keyRes.publicKey);

      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const existing = reg ? await reg.pushManager.getSubscription() : null;
      setSubscribedEndpoint(existing ? existing.endpoint : null);
    } catch {
      // Leave defaults quietly if offline during initial check
    }
  }, [supported]);

  useEffect(() => {
    void syncState();
  }, [syncState]);

  if (!supported || !serverEnabled || !publicKey) {
    return null;
  }

  const isSubscribed = subscribedEndpoint !== null;

  const handleToggle = async () => {
    if (!token) {
      onRequireAuth();
      return;
    }
    if (isOffline || busy) return;

    setBusy(true);
    setNotice(null);

    try {
      const reg =
        (await navigator.serviceWorker.getRegistration('/sw.js')) ??
        (await registerServiceWorker());

      if (!reg) {
        setNotice('Service Worker unavailable for push');
        return;
      }

      if (isSubscribed) {
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          await sub.unsubscribe();
          await api.unsubscribePush(sub.endpoint, token);
        }
        setSubscribedEndpoint(null);
        setNotice('Wicket alerts off');
        return;
      }

      const permission = await window.Notification.requestPermission();
      if (permission !== 'granted') {
        setNotice('Notification permission blocked');
        return;
      }

      const subscription = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey),
      });

      const raw = subscription.toJSON();
      const p256dh = raw.keys?.p256dh;
      const auth = raw.keys?.auth;

      if (!raw.endpoint || !p256dh || !auth) {
        setNotice('Push keys unavailable in browser');
        return;
      }

      await api.subscribePush(
        {
          matchId,
          subscription: {
            endpoint: raw.endpoint,
            keys: { p256dh, auth },
          },
        },
        token,
      );

      setSubscribedEndpoint(raw.endpoint);
      setNotice('Wicket push enabled');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Unable to update wicket alerts');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-1.5">
      <button
        type="button"
        disabled={isOffline || busy}
        onClick={() => void handleToggle()}
        title={
          notice ?? (isSubscribed ? 'Disable wicket push alerts' : 'Enable wicket push alerts')
        }
        aria-pressed={isSubscribed}
        className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-50 ${
          isSubscribed
            ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/25'
            : 'bg-slate-800 text-slate-200 ring-1 ring-slate-700 hover:bg-slate-700'
        }`}
      >
        {isSubscribed ? (
          <Bell className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
        ) : (
          <BellOff className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        )}
        <span>{isSubscribed ? 'Wicket Alerts On' : 'Wicket Alerts'}</span>
      </button>
      {notice && (
        <span className="hidden text-[11px] text-slate-400 sm:inline" role="status">
          {notice}
        </span>
      )}
    </div>
  );
}
