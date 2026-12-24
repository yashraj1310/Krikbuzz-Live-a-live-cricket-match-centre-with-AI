import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  Bot,
  HelpCircle,
  MessageSquarePlus,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { AiConversationDto, AskResponseDto } from '@krikbuzz/shared';
import { api, ApiError } from '../lib/api';

interface AskEntry {
  id: string;
  question: string;
  response: AskResponseDto;
  askedAt: string;
}

interface AskMatchPanelProps {
  matchId: string;
  token: string | null;
  isOffline: boolean;
  onRequireAuth: () => void;
  voiceSlot?: (params: {
    onTranscript: (question: string) => void;
    latestAnswer: string | null;
    disabled: boolean;
  }) => ReactNode;
}

const QUICK_PROMPTS = [
  'Who is the top scorer?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'How many runs were scored in the previous over?',
  'What happened on the last ball?',
  'Who won the toss?',
];

export function AskMatchPanel({
  matchId,
  token,
  isOffline,
  onRequireAuth,
  voiceSlot,
}: AskMatchPanelProps) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [streamingText, setStreamingText] = useState<string | null>(null);
  const [streamingQuestion, setStreamingQuestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [entries, setEntries] = useState<AskEntry[]>([]);
  const [conversations, setConversations] = useState<AiConversationDto[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | undefined>(undefined);

  const loadConversations = useCallback(async () => {
    if (!token || isOffline) return;
    try {
      const res = await api.getAskConversations(matchId, token);
      setConversations(res.conversations);
    } catch {
      // Non-fatal; allow fresh chat cleanly
    }
  }, [matchId, token, isOffline]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const selectConversation = (conv: AiConversationDto) => {
    setActiveConversationId(conv.id);
    const paired: AskEntry[] = [];
    for (let i = 0; i < conv.messages.length; i += 2) {
      const qMsg = conv.messages[i];
      const aMsg = conv.messages[i + 1];
      if (qMsg && aMsg) {
        paired.unshift({
          id: aMsg.id,
          question: qMsg.content,
          response: {
            answer: aMsg.content,
            grounded: aMsg.grounded,
            status: 'ok',
            refused: aMsg.refused,
            conversationId: conv.id,
          },
          askedAt: aMsg.createdAt,
        });
      }
    }
    setEntries(paired);
  };

  const handleDeleteConversation = async (convId: string) => {
    if (!token) return;
    try {
      await api.deleteAskConversation(matchId, convId, token);
      if (activeConversationId === convId) {
        setActiveConversationId(undefined);
        setEntries([]);
      }
      await loadConversations();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete conversation');
    }
  };

  const submitQuestion = useCallback(
    async (rawQuestion: string) => {
      const cleaned = rawQuestion.trim();
      if (!token || cleaned.length < 3 || isOffline || asking) return;

      setAsking(true);
      setError(null);
      setStreamingQuestion(cleaned);
      setStreamingText('');

      try {
        const res = await api.askMatchStream(
          matchId,
          cleaned,
          token,
          activeConversationId,
          (partial) => setStreamingText(partial),
        );
        if (res.conversationId) {
          setActiveConversationId(res.conversationId);
        }
        setEntries((prev) => [
          {
            id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
            question: cleaned,
            response: res,
            askedAt: new Date().toISOString(),
          },
          ...prev,
        ]);
        setQuestion('');
        void loadConversations();
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to answer question right now.');
      } finally {
        setAsking(false);
        setStreamingText(null);
        setStreamingQuestion(null);
      }
    },
    [activeConversationId, asking, isOffline, loadConversations, matchId, token],
  );

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submitQuestion(question);
  };

  const latestAnswer = entries[0]?.response.answer ?? null;

  return (
    <section
      aria-label="Ask the Match AI Q&A"
      className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-extrabold text-slate-900 dark:text-white">
            <Bot className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Ask the Match Assistant
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Streamed answers strictly grounded in stored PostgreSQL deliveries &amp; stats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {token && entries.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setActiveConversationId(undefined);
                setEntries([]);
              }}
              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
              New Chat
            </button>
          )}

          {voiceSlot &&
            token &&
            voiceSlot({
              onTranscript: (spoken) => {
                setQuestion(spoken);
                void submitQuestion(spoken);
              },
              latestAnswer,
              disabled: isOffline || asking,
            })}
        </div>
      </div>

      {!token ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-950/70">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Sign in to ask grounded questions and keep conversation history for this match.
          </p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="min-h-[40px] rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-500 dark:bg-emerald-500 dark:text-slate-950"
          >
            Log in to Ask
          </button>
        </div>
      ) : (
        <>
          {conversations.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <span className="shrink-0 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                History:
              </span>
              {conversations.map((conv) => (
                <div
                  key={conv.id}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-full border pl-3 pr-1.5 py-1 text-[11px] font-semibold ${
                    activeConversationId === conv.id
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-800 dark:text-emerald-200'
                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectConversation(conv)}
                    className="max-w-[140px] truncate hover:underline"
                  >
                    {conv.title}
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete conversation ${conv.title}`}
                    onClick={() => void handleDeleteConversation(conv.id)}
                    className="rounded-full p-1 text-slate-400 hover:text-rose-500"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex gap-2">
            <label htmlFor="ask-match-input" className="sr-only">
              Ask a question about this match
            </label>
            <input
              id="ask-match-input"
              type="text"
              maxLength={300}
              value={question}
              disabled={isOffline || asking}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder={
                isOffline
                  ? 'Ask the Match requires network connectivity'
                  : 'e.g., Who is the top scorer?'
              }
              className="min-h-[44px] flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-emerald-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:placeholder-slate-500"
            />
            <button
              type="submit"
              disabled={isOffline || asking || question.trim().length < 3}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-emerald-500 dark:text-slate-950"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              {asking ? 'Streaming...' : 'Ask'}
            </button>
          </form>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={isOffline || asking}
                onClick={() => void submitQuestion(prompt)}
                className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-emerald-500/60 hover:text-slate-900 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:text-white"
              >
                {prompt}
              </button>
            ))}
          </div>
        </>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200"
        >
          {error}
        </div>
      )}

      {streamingQuestion && streamingText !== null && (
        <article className="rounded-xl border border-emerald-500/40 bg-emerald-500/5 p-3.5">
          <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
            Q: {streamingQuestion}
          </p>
          <p className="mt-2 text-sm leading-relaxed text-slate-700 dark:text-slate-100">
            {streamingText}
            <span className="ml-1 inline-block h-3.5 w-1.5 animate-pulse bg-emerald-500 align-middle" />
          </p>
        </article>
      )}

      {entries.length === 0 && streamingText === null ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-950/60 dark:text-slate-400">
          Pick a suggested question above or ask anything about runs, wickets, batters, overs, or
          deliveries.
        </div>
      ) : (
        <div className="space-y-3">
          {entries.map((entry) => (
            <article
              key={entry.id}
              className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/80"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                  Q: {entry.question}
                </p>
                {entry.response.status === 'unavailable_quota' ? (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Quota Exhausted
                  </span>
                ) : entry.response.refused ? (
                  <span className="inline-flex items-center gap-1 rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    <HelpCircle className="h-3 w-3" aria-hidden="true" />
                    Honest Refusal (No Data)
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                    Verified Match Data
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                {entry.response.answer}
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
