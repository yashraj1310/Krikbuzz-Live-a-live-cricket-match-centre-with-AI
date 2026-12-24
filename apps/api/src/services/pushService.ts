import { and, eq } from 'drizzle-orm';
import { sendNotification } from 'web-push';
import type { PushSubscriptionInput } from '@krikbuzz/shared';
import type { AppDatabase } from '../db/client.js';
import { pushSubscriptions } from '../db/schema.js';

export interface PushSubscriptionTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushTransport {
  send(target: PushSubscriptionTarget, payloadJson: string): Promise<{ statusCode: number }>;
}

export interface WicketPushPayload {
  matchId: string;
  seq: number;
  batterName: string;
  bowlerName: string;
  wicketType: string | null;
  score: number;
  wickets: number;
  overs: string;
}

export interface VapidConfig {
  subject: string;
  publicKey: string;
  privateKey: string;
}

export interface WicketDispatchResult {
  attempted: number;
  sent: number;
  pruned: number;
  failed: number;
}

class WebPushTransport implements PushTransport {
  constructor(private readonly vapid: VapidConfig) {}

  async send(target: PushSubscriptionTarget, payloadJson: string): Promise<{ statusCode: number }> {
    const res = await sendNotification(
      {
        endpoint: target.endpoint,
        keys: {
          p256dh: target.p256dh,
          auth: target.auth,
        },
      },
      payloadJson,
      {
        TTL: 60,
        vapidDetails: {
          subject: this.vapid.subject || 'mailto:admin@krikbuzz.local',
          publicKey: this.vapid.publicKey,
          privateKey: this.vapid.privateKey,
        },
      },
    );
    return { statusCode: res.statusCode };
  }
}

export class WicketPushService {
  private readonly transport: PushTransport | null;
  private readonly enabled: boolean;

  constructor(
    private readonly db: AppDatabase,
    private readonly vapid: VapidConfig,
    customTransport?: PushTransport,
  ) {
    const hasKeys = vapid.publicKey.trim().length > 0 && vapid.privateKey.trim().length > 0;
    this.enabled = hasKeys || Boolean(customTransport);
    if (customTransport) {
      this.transport = customTransport;
    } else if (hasKeys) {
      this.transport = new WebPushTransport(vapid);
    } else {
      this.transport = null;
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getPublicKey(): string | null {
    const key = this.vapid.publicKey.trim();
    return key.length > 0 ? key : null;
  }

  async subscribe(userId: string, input: PushSubscriptionInput): Promise<void> {
    await this.db
      .insert(pushSubscriptions)
      .values({
        userId,
        matchId: input.matchId,
        endpoint: input.subscription.endpoint,
        p256dh: input.subscription.keys.p256dh,
        auth: input.subscription.keys.auth,
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          userId,
          matchId: input.matchId,
          p256dh: input.subscription.keys.p256dh,
          auth: input.subscription.keys.auth,
        },
      });
  }

  async unsubscribe(userId: string, endpoint: string): Promise<boolean> {
    const deleted = await this.db
      .delete(pushSubscriptions)
      .where(and(eq(pushSubscriptions.userId, userId), eq(pushSubscriptions.endpoint, endpoint)))
      .returning({ id: pushSubscriptions.id });

    return deleted.length > 0;
  }

  async dispatchWicketNotification(
    rawPayload: Record<string, unknown>,
  ): Promise<WicketDispatchResult> {
    if (!this.transport) {
      return { attempted: 0, sent: 0, pruned: 0, failed: 0 };
    }

    const payload = normalizeWicketPayload(rawPayload);
    if (!payload) {
      return { attempted: 0, sent: 0, pruned: 0, failed: 0 };
    }

    const targets = await this.db
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.matchId, payload.matchId));

    if (targets.length === 0) {
      return { attempted: 0, sent: 0, pruned: 0, failed: 0 };
    }

    const dismissal = payload.wicketType ? ` (${payload.wicketType})` : '';
    const notificationJson = JSON.stringify({
      type: 'wicket',
      title: `WICKET! ${payload.batterName} out${dismissal}`,
      body: `By ${payload.bowlerName} • Score ${payload.score}/${payload.wickets} (${payload.overs} ov)`,
      url: `/match/${encodeURIComponent(payload.matchId)}`,
      tag: `krikbuzz-wicket-${payload.matchId}-${payload.seq}`,
      data: payload,
    });

    let sent = 0;
    let pruned = 0;
    let failed = 0;

    await Promise.all(
      targets.map(async (target) => {
        try {
          const result = await this.transport!.send(target, notificationJson);
          if (result.statusCode === 404 || result.statusCode === 410) {
            await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, target.id));
            pruned++;
          } else {
            sent++;
          }
        } catch (err) {
          const status = extractStatusCode(err);
          if (status === 404 || status === 410) {
            await this.db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, target.id));
            pruned++;
          } else {
            failed++;
          }
        }
      }),
    );

    return { attempted: targets.length, sent, pruned, failed };
  }
}

function extractStatusCode(err: unknown): number | null {
  if (typeof err === 'object' && err !== null && 'statusCode' in err) {
    const code = Number((err as { statusCode?: unknown }).statusCode);
    return Number.isFinite(code) ? code : null;
  }
  return null;
}

function normalizeWicketPayload(raw: Record<string, unknown>): WicketPushPayload | null {
  const matchId = typeof raw.matchId === 'string' ? raw.matchId : null;
  const seq = typeof raw.seq === 'number' ? raw.seq : null;
  const batterName = typeof raw.batterName === 'string' ? raw.batterName : null;
  const bowlerName = typeof raw.bowlerName === 'string' ? raw.bowlerName : null;
  const score = typeof raw.score === 'number' ? raw.score : null;
  const wickets = typeof raw.wickets === 'number' ? raw.wickets : null;
  const overs = typeof raw.overs === 'string' ? raw.overs : null;
  const wicketType = typeof raw.wicketType === 'string' ? raw.wicketType : null;

  if (
    !matchId ||
    seq === null ||
    !batterName ||
    !bowlerName ||
    score === null ||
    wickets === null ||
    !overs
  ) {
    return null;
  }

  return {
    matchId,
    seq,
    batterName,
    bowlerName,
    wicketType,
    score,
    wickets,
    overs,
  };
}
