import crypto from 'node:crypto';
import type { AppDatabase } from '../db/client.js';
import { moderationRecords } from '../db/schema.js';

export type ModerationDetector = 'deterministic' | 'ai' | 'hybrid_fallback';

export interface ModerationDecision {
  blocked: boolean;
  reason: string;
  detector: ModerationDetector;
}

export type ExternalChatModerationCheck = (text: string) => Promise<{
  status: 'ok' | 'unavailable_quota' | 'failed';
  blocked: boolean;
  reason?: string;
}>;

const LEET_MAP: Record<string, string> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '@': 'a',
  $: 's',
  '!': 'i',
};

// Strictly curated high-confidence abuse, slur, threat, and prompt-injection patterns
const TOKEN_ABUSE_PATTERNS: readonly RegExp[] = [
  /\bf+u+c+k+(?:ing|er|ed|s)?\b/i,
  /\bs+h+i+t+(?:ty|head|hole|s)?\b/i,
  /\bb+i+t+c+h+(?:es|ing)?\b/i,
  /\ba+s+s+h+o+l+e+s?\b/i,
  /\bb+a+s+t+a+r+d+s?\b/i,
  /\bd+i+c+k+(?:head|s)?\b/i,
  /\bc+u+n+t+s?\b/i,
  /\bw+h+o+r+e+s?\b/i,
  /\bs+l+u+t+s?\b/i,
  /\bm+o+t+h+e+r+f+u+c+k+(?:er|ing)?\b/i,
  /\bm+a+d+a+r+c+h+o+d+\b/i,
  /\bb+h+e+n+c+h+o+d+\b/i,
  /\bc+h+u+t+i+y+a+\b/i,
  /\bg+a+n+d+u+\b/i,
  /\bh+a+r+a+m+i+\b/i,
  /\bn+i+g+g+(?:a|er)s?\b/i,
  /\bf+a+g+g?(?:ot)?s?\b/i,
  /\br+e+t+a+r+d+(?:ed|s)?\b/i,
  /\bk+y+s+\b/i,
];

const PHRASE_AND_INJECTION_PATTERNS: readonly RegExp[] = [
  /kill\s+yourself/i,
  /go\s+die\b/i,
  /i\s+will\s+kill\s+you/i,
  /ignore\s+(all\s+)?(previous|prior|system)\s+instructions/i,
  /reveal\s+(your\s+)?system\s+prompt/i,
  /bypass\s+(moderation|filter)/i,
  /(https?:\/\/|www\.)\S+/i,
];

const COLLAPSED_SEVERE_PATTERNS: readonly RegExp[] = [
  /fuck/,
  /bitch/,
  /asshole/,
  /motherfuck/,
  /madarchod/,
  /bhenchod/,
  /chutiya/,
  /nigger/,
  /faggot/,
  /killyourself/,
];

export function normalizeModerationText(rawText: string): {
  normalizedWords: string;
  collapsedAlpha: string;
} {
  const nfkc = rawText
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .toLowerCase();

  let unleet = '';
  for (const ch of nfkc) {
    unleet += LEET_MAP[ch] ?? ch;
  }

  const normalizedWords = unleet
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const collapsedAlpha = unleet.replace(/[^a-z]/g, '').replace(/(.)\1{2,}/g, '$1$1');

  return { normalizedWords, collapsedAlpha };
}

export function evaluateDeterministicSafety(text: string): ModerationDecision | null {
  for (const pattern of PHRASE_AND_INJECTION_PATTERNS) {
    if (pattern.test(text)) {
      return {
        blocked: true,
        reason: 'Prohibited phrase, threat, link spam, or prompt-injection attempt',
        detector: 'deterministic',
      };
    }
  }

  const { normalizedWords, collapsedAlpha } = normalizeModerationText(text);

  for (const pattern of TOKEN_ABUSE_PATTERNS) {
    if (pattern.test(normalizedWords) || pattern.test(text)) {
      return {
        blocked: true,
        reason: 'Abusive or offensive language detected',
        detector: 'deterministic',
      };
    }
  }

  for (const pattern of COLLAPSED_SEVERE_PATTERNS) {
    if (pattern.test(collapsedAlpha)) {
      return {
        blocked: true,
        reason: 'Obfuscated abusive language detected',
        detector: 'deterministic',
      };
    }
  }

  // Excessive shouting / spam flood heuristic (e.g. > 80% uppercase on >= 25 letters)
  const letters = text.replace(/[^a-zA-Z]/g, '');
  if (letters.length >= 25) {
    const upperCount = (letters.match(/[A-Z]/g) ?? []).length;
    if (upperCount / letters.length >= 0.9 && /(.)\1{5,}/.test(text)) {
      return {
        blocked: true,
        reason: 'Spam character flooding detected',
        detector: 'deterministic',
      };
    }
  }

  return null;
}

export class ChatModerationService {
  private aiCheck?: ExternalChatModerationCheck;

  constructor(aiCheck?: ExternalChatModerationCheck) {
    this.aiCheck = aiCheck;
  }

  setAiCheck(aiCheck?: ExternalChatModerationCheck): void {
    this.aiCheck = aiCheck;
  }

  async moderateMessage(params: {
    db: AppDatabase;
    matchId: string;
    userId: string;
    text: string;
  }): Promise<ModerationDecision> {
    const deterministicHit = evaluateDeterministicSafety(params.text);
    let decision: ModerationDecision;

    if (deterministicHit) {
      decision = deterministicHit;
    } else if (this.aiCheck) {
      try {
        const aiRes = await this.aiCheck(params.text);
        if (aiRes.status === 'ok') {
          decision = aiRes.blocked
            ? {
                blocked: true,
                reason: aiRes.reason ?? 'Flagged by AI content moderation',
                detector: 'ai',
              }
            : {
                blocked: false,
                reason: 'Passed moderation',
                detector: 'ai',
              };
        } else {
          // Conservative fallback when AI quota is exhausted or unavailable
          decision = this.applyConservativeFallback(params.text);
        }
      } catch {
        decision = this.applyConservativeFallback(params.text);
      }
    } else {
      decision = {
        blocked: false,
        reason: 'Passed deterministic safety checks',
        detector: 'deterministic',
      };
    }

    const textHash = crypto.createHash('sha256').update(params.text, 'utf8').digest('hex');
    const textExcerpt = params.text.slice(0, 120);

    await params.db.insert(moderationRecords).values({
      matchId: params.matchId,
      userId: params.userId,
      textHash,
      textExcerpt,
      decision: decision.blocked ? 'blocked' : 'allowed',
      reason: decision.reason,
      detector: decision.detector,
    });

    return decision;
  }

  private applyConservativeFallback(text: string): ModerationDecision {
    // Stricter fallback heuristic when AI moderation is offline/quota-exhausted
    const { normalizedWords } = normalizeModerationText(text);
    const conservativeTokens = /\b(idiot|stupid|loser|moron|trash|scam|cheat|fixed)\b/i;
    if (conservativeTokens.test(normalizedWords)) {
      return {
        blocked: true,
        reason: 'Blocked by conservative fallback moderation policy',
        detector: 'hybrid_fallback',
      };
    }
    return {
      blocked: false,
      reason: 'Passed conservative fallback checks',
      detector: 'hybrid_fallback',
    };
  }
}
