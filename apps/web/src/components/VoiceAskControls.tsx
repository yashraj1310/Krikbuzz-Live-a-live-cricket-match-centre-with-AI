import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Volume2, VolumeX } from 'lucide-react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  readonly length: number;
  [index: number]: SpeechRecognitionAlternativeLike | undefined;
}

interface SpeechRecognitionEventLike extends Event {
  readonly results: {
    readonly length: number;
    [index: number]: SpeechRecognitionResultLike | undefined;
  };
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

interface VoiceAskControlsProps {
  onTranscript: (question: string) => void;
  latestAnswer: string | null;
  disabled: boolean;
}

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function VoiceAskControls({ onTranscript, latestAnswer, disabled }: VoiceAskControlsProps) {
  const [recognitionCtor] = useState<SpeechRecognitionCtor | null>(getSpeechRecognitionCtor);
  const [ttsSupported] = useState<boolean>(isSpeechSynthesisSupported);
  const [listening, setListening] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const lastSpokenRef = useRef<string | null>(null);

  useEffect(() => {
    if (!readAloud || !ttsSupported || !latestAnswer) return;
    if (lastSpokenRef.current === latestAnswer) return;
    lastSpokenRef.current = latestAnswer;

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(latestAnswer);
    utterance.lang = 'en-IN';
    window.speechSynthesis.speak(utterance);
  }, [latestAnswer, readAloud, ttsSupported]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (ttsSupported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [ttsSupported]);

  const toggleListening = () => {
    if (!recognitionCtor || disabled) return;
    setVoiceError(null);

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    try {
      const recognition = new recognitionCtor();
      recognition.lang = 'en-IN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;

      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript?.trim() ?? '';
        if (transcript.length >= 3) {
          onTranscript(transcript);
        } else {
          setVoiceError('Could not hear a clear question. Please speak or type below.');
        }
      };

      recognition.onerror = (event) => {
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setVoiceError('Microphone permission denied.');
        } else if (event.error !== 'aborted') {
          setVoiceError('Voice input unavailable right now; please type your question.');
        }
        setListening(false);
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError('Unable to start voice recognition.');
    }
  };

  const toggleReadAloud = () => {
    if (!ttsSupported) return;
    if (readAloud) {
      window.speechSynthesis.cancel();
      setReadAloud(false);
    } else {
      setReadAloud(true);
    }
  };

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {recognitionCtor ? (
          <button
            type="button"
            disabled={disabled}
            onClick={toggleListening}
            aria-pressed={listening}
            aria-label={listening ? 'Stop voice question' : 'Ask the Match by voice'}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${
              listening
                ? 'bg-rose-600 text-white animate-pulse'
                : 'border border-slate-300 bg-slate-50 text-slate-800 hover:border-emerald-500/60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:text-white'
            }`}
          >
            {listening ? (
              <MicOff className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Mic
                className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                aria-hidden="true"
              />
            )}
            <span>{listening ? 'Listening...' : 'Voice Ask'}</span>
          </button>
        ) : (
          <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
            Voice input unsupported (use text)
          </span>
        )}

        {ttsSupported && (
          <button
            type="button"
            onClick={toggleReadAloud}
            aria-pressed={readAloud}
            aria-label={readAloud ? 'Disable spoken answers' : 'Read answers aloud'}
            className={`inline-flex min-h-[34px] items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
              readAloud
                ? 'bg-emerald-500/20 text-emerald-700 ring-1 ring-emerald-500/40 dark:text-emerald-300'
                : 'border border-slate-300 bg-slate-50 text-slate-700 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:text-white'
            }`}
          >
            {readAloud ? (
              <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>{readAloud ? 'Voice On' : 'Read Aloud'}</span>
          </button>
        )}
      </div>

      {voiceError && (
        <p role="status" className="text-[11px] text-amber-700 dark:text-amber-300">
          {voiceError}
        </p>
      )}
    </div>
  );
}
