import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MessageSquare, Send, ShieldAlert, Timer } from 'lucide-react';
import type { ChatMessageDto } from '@krikbuzz/shared';
import { api, ApiError } from '../lib/api';

interface ChatPanelProps {
  matchId: string;
  messages: ChatMessageDto[];
  token: string | null;
  currentUserId: string | null;
  isOffline: boolean;
  onRequireAuth: () => void;
  onMessageSent: (message: ChatMessageDto) => void;
}

const MAX_CHAT_CHARS = 500;

export function ChatPanel({
  matchId,
  messages,
  token,
  currentUserId,
  isOffline,
  onRequireAuth,
  onMessageSent,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<{
    kind: 'moderation' | 'rate' | 'generic';
    text: string;
  } | null>(null);
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (cooldownSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [cooldownSeconds]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = text.trim();
    if (!token || !trimmed || isOffline || sending || cooldownSeconds > 0) return;

    setSending(true);
    setError(null);
    try {
      const res = await api.postChat(matchId, trimmed, token);
      onMessageSent(res.message);
      setText((prev) => (prev.trim() === trimmed ? '' : prev));
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 422) {
          setError({
            kind: 'moderation',
            text: err.message || 'Message blocked by chat moderation policy.',
          });
        } else if (err.status === 429) {
          const waitSec = err.retryAfterSeconds ?? 10;
          setCooldownSeconds(waitSec);
          setError({
            kind: 'rate',
            text: `Rate limit reached (max 5 messages / 10s). Try again in ${waitSec}s.`,
          });
        } else {
          setError({ kind: 'generic', text: err.message });
        }
      } else {
        setError({ kind: 'generic', text: 'Failed to send chat message.' });
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Live fan chat"
      className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-700/60 dark:bg-[#182233]/95"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-700/55">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
          <MessageSquare
            className="h-4 w-4 text-emerald-600 dark:text-emerald-400"
            aria-hidden="true"
          />
          Live Fan Chat
        </h2>
        <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
          Max 5 msgs / 10s • Moderated
        </span>
      </div>

      <div
        className="h-72 space-y-2.5 overflow-y-auto p-4 sm:h-80"
        aria-live="polite"
        aria-relevant="additions"
      >
        {messages.length === 0 ? (
          <div className="flex h-full items-center justify-center text-center text-xs text-slate-500 dark:text-slate-400">
            No fan messages yet. Start the stadium conversation!
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = currentUserId !== null && msg.userId === currentUserId;
            return (
              <div
                key={msg.id}
                className={`rounded-xl border px-3 py-2 ${
                  isMine
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-slate-200 bg-slate-50 dark:border-slate-700/55 dark:bg-[#121b28]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {msg.userName}
                    {isMine && (
                      <span className="ml-1.5 rounded bg-emerald-500/20 px-1 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                        You
                      </span>
                    )}
                  </span>
                  <time
                    dateTime={msg.createdAt}
                    className="tabular-nums text-[10px] text-slate-400"
                  >
                    {new Date(msg.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </time>
                </div>
                <p className="mt-1 break-words text-sm text-slate-800 dark:text-slate-100">
                  {msg.text}
                </p>
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      <div className="border-t border-slate-200 p-3.5 dark:border-slate-700/55">
        {error && (
          <div
            role="alert"
            className={`mb-3 flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
              error.kind === 'moderation'
                ? 'border-rose-500/50 bg-rose-500/15 text-rose-800 dark:text-rose-200'
                : error.kind === 'rate'
                  ? 'border-amber-500/50 bg-amber-500/15 text-amber-800 dark:text-amber-200'
                  : 'border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200'
            }`}
          >
            {error.kind === 'rate' ? (
              <Timer className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {error.text}
              {cooldownSeconds > 0 && ` (${cooldownSeconds}s left)`}
            </span>
          </div>
        )}

        {!token ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 dark:border-slate-700/60 dark:bg-[#121b28]">
            <span className="text-xs text-slate-600 dark:text-slate-300">
              Log in to join the match chat.
            </span>
            <button
              type="button"
              onClick={onRequireAuth}
              className="min-h-[38px] rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
            >
              Log in
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2">
            <div className="flex gap-2">
              <label htmlFor="chat-message-input" className="sr-only">
                Chat message
              </label>
              <input
                id="chat-message-input"
                type="text"
                maxLength={MAX_CHAT_CHARS}
                value={text}
                disabled={isOffline || sending || cooldownSeconds > 0}
                onChange={(e) => setText(e.target.value)}
                placeholder={
                  isOffline
                    ? 'Chat unavailable while offline'
                    : cooldownSeconds > 0
                      ? `Rate limit active (${cooldownSeconds}s)...`
                      : 'Cheer on your team...'
                }
                className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-500 focus:outline-none disabled:opacity-50 dark:border-slate-700/70 dark:bg-[#121b28] dark:text-white dark:placeholder-slate-400"
              />
              <button
                type="submit"
                disabled={isOffline || sending || cooldownSeconds > 0 || text.trim().length === 0}
                aria-label="Send chat message"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </div>
            <div className="flex justify-end">
              <span className="tabular-nums text-[11px] text-slate-400">
                {text.length} / {MAX_CHAT_CHARS}
              </span>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
