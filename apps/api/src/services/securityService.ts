import crypto from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { SecurityAuditLogDto, UserRole, UserSessionDto } from '@krikbuzz/shared';
import { signAccessToken } from '../auth/jwt.js';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/client.js';
import { securityAuditLogs, userSessions, users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';

const ACTIVE_JTI_CACHE_TTL_SEC = 300;
const REVOKED_JTI_CACHE_TTL_SEC = 86_400;

export interface SecurityAuditInput {
  userId?: string | null;
  eventType: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  sessionId: string;
  jti: string;
  expiresAt: Date;
}

export interface RotatedSession extends IssuedSession {
  user: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
  };
}

export async function recordSecurityAudit(
  db: AppDatabase,
  entry: SecurityAuditInput,
): Promise<void> {
  try {
    await db.insert(securityAuditLogs).values({
      userId: entry.userId ?? null,
      eventType: entry.eventType,
      ipAddress: entry.ipAddress ? entry.ipAddress.slice(0, 120) : null,
      userAgent: entry.userAgent ? entry.userAgent.slice(0, 240) : null,
      metadataJson: entry.metadata ?? null,
    });
  } catch {
    // Audit write must never break primary security rejection paths
  }
}

export function hashRefreshToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export function summarizeDeviceLabel(userAgent: string | undefined): string {
  if (!userAgent) return 'API Client / Unknown';
  const ua = userAgent.toLowerCase();
  const browser = ua.includes('edg/')
    ? 'Edge'
    : ua.includes('chrome/')
      ? 'Chrome'
      : ua.includes('firefox/')
        ? 'Firefox'
        : ua.includes('safari/')
          ? 'Safari'
          : 'Client';
  const os = ua.includes('windows')
    ? 'Windows'
    : ua.includes('android')
      ? 'Android'
      : ua.includes('iphone') || ua.includes('ipad')
        ? 'iOS'
        : ua.includes('mac os')
          ? 'macOS'
          : ua.includes('linux')
            ? 'Linux'
            : 'Device';
  return `${browser} on ${os}`;
}

export function maskIpAddress(ip: string): string {
  if (ip === '127.0.0.1' || ip === '::1') return ip;
  const ipv4Parts = ip.split('.');
  if (ipv4Parts.length === 4) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.*.*`;
  }
  return ip.slice(0, 14) + '...';
}

export class SessionService {
  private readonly ttlDays: number;

  constructor(
    private readonly db: AppDatabase,
    private readonly redis: Redis,
    private readonly env: AppEnv,
  ) {
    this.ttlDays = env.REFRESH_TOKEN_TTL_DAYS;
  }

  private async markJtiActive(jti: string, userId: string): Promise<void> {
    await this.redis.set(`sess:active:${jti}`, userId, 'EX', ACTIVE_JTI_CACHE_TTL_SEC);
  }

  private async markJtiRevoked(jti: string): Promise<void> {
    await this.redis.del(`sess:active:${jti}`);
    await this.redis.set(`sess:revoked:${jti}`, '1', 'EX', REVOKED_JTI_CACHE_TTL_SEC);
  }

  async createSession(params: {
    user: { id: string; email: string; role: UserRole };
    ipAddress: string;
    userAgent?: string;
  }): Promise<IssuedSession> {
    const jti = crypto.randomUUID();
    const rawRefreshToken = crypto.randomBytes(32).toString('base64url');
    const rtHash = hashRefreshToken(rawRefreshToken);
    const expiresAt = new Date(Date.now() + this.ttlDays * 86_400_000);
    const deviceLabel = summarizeDeviceLabel(params.userAgent);

    const [created] = await this.db
      .insert(userSessions)
      .values({
        userId: params.user.id,
        tokenJti: jti,
        refreshTokenHash: rtHash,
        deviceLabel,
        ipAddress: params.ipAddress.slice(0, 120),
        expiresAt,
      })
      .returning({ id: userSessions.id });

    if (!created) {
      throw new AppError(500, 'SESSION_CREATE_FAILED', 'Unable to initialize user session');
    }

    await this.markJtiActive(jti, params.user.id);

    const accessToken = signAccessToken(
      { id: params.user.id, email: params.user.email, role: params.user.role, jti },
      this.env.JWT_SECRET,
      this.env.JWT_EXPIRES_IN,
    );

    return {
      accessToken,
      refreshToken: rawRefreshToken,
      sessionId: created.id,
      jti,
      expiresAt,
    };
  }

  async isTokenJtiActive(jti: string | undefined): Promise<boolean> {
    if (!jti) return false;

    const revokedFlag = await this.redis.get(`sess:revoked:${jti}`);
    if (revokedFlag === '1') {
      return false;
    }

    const activeUser = await this.redis.get(`sess:active:${jti}`);
    if (activeUser) {
      return true;
    }

    const [row] = await this.db
      .select({
        id: userSessions.id,
        userId: userSessions.userId,
        revokedAt: userSessions.revokedAt,
        expiresAt: userSessions.expiresAt,
      })
      .from(userSessions)
      .where(eq(userSessions.tokenJti, jti))
      .limit(1);

    if (!row || row.revokedAt !== null || row.expiresAt <= new Date()) {
      return false;
    }

    await this.markJtiActive(jti, row.userId);
    return true;
  }

  async rotateRefreshSession(
    rawRefreshToken: string,
    ipAddress: string,
    userAgent?: string,
  ): Promise<RotatedSession> {
    const rtHash = hashRefreshToken(rawRefreshToken);

    const txResult = await this.db.transaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(userSessions)
        .where(eq(userSessions.refreshTokenHash, rtHash))
        .for('update')
        .limit(1);

      if (!session) {
        return { kind: 'missing' as const };
      }

      if (session.revokedAt !== null) {
        // Refresh token reuse indicates theft: revoke all sessions for this account immediately
        const activeRows = await tx
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(userSessions.userId, session.userId), isNull(userSessions.revokedAt)))
          .returning({ tokenJti: userSessions.tokenJti });

        return {
          kind: 'reused' as const,
          userId: session.userId,
          revokedJtis: [session.tokenJti, ...activeRows.map((r) => r.tokenJti)],
        };
      }

      if (session.expiresAt <= new Date()) {
        await tx
          .update(userSessions)
          .set({ revokedAt: new Date() })
          .where(eq(userSessions.id, session.id));
        return { kind: 'expired' as const, jti: session.tokenJti };
      }

      const [user] = await tx
        .select({
          id: users.id,
          email: users.email,
          name: users.name,
          role: users.role,
        })
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);

      if (!user) {
        return { kind: 'missing' as const };
      }

      const nextJti = crypto.randomUUID();
      const nextRefreshToken = crypto.randomBytes(32).toString('base64url');
      const nextHash = hashRefreshToken(nextRefreshToken);
      const nextExpiry = new Date(Date.now() + this.ttlDays * 86_400_000);

      // Keep the rotated row with revokedAt set so any future replay of old rtHash triggers reuse detection
      await tx
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(eq(userSessions.id, session.id));

      const [nextSession] = await tx
        .insert(userSessions)
        .values({
          userId: user.id,
          tokenJti: nextJti,
          refreshTokenHash: nextHash,
          ipAddress: ipAddress.slice(0, 120),
          deviceLabel: summarizeDeviceLabel(userAgent),
          expiresAt: nextExpiry,
          lastSeenAt: new Date(),
        })
        .returning({ id: userSessions.id });

      if (!nextSession) {
        throw new AppError(500, 'SESSION_ROTATE_FAILED', 'Unable to rotate session');
      }

      return {
        kind: 'rotated' as const,
        oldJti: session.tokenJti,
        sessionId: nextSession.id,
        nextJti,
        nextRefreshToken,
        nextExpiry,
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          role: user.role as UserRole,
        },
      };
    });

    if (txResult.kind === 'missing') {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh session is invalid');
    }

    if (txResult.kind === 'reused') {
      await Promise.all(txResult.revokedJtis.map((jti) => this.markJtiRevoked(jti)));
      await recordSecurityAudit(this.db, {
        userId: txResult.userId,
        eventType: 'token_reuse_detected',
        ipAddress,
        userAgent,
        metadata: { revokedSessions: txResult.revokedJtis.length },
      });
      throw new AppError(
        401,
        'SESSION_COMPROMISED',
        'Refresh token reuse detected. All sessions revoked; please sign in again.',
      );
    }

    if (txResult.kind === 'expired') {
      await this.markJtiRevoked(txResult.jti);
      throw new AppError(401, 'SESSION_EXPIRED', 'Session has expired; please sign in again.');
    }

    await this.markJtiRevoked(txResult.oldJti);
    await this.markJtiActive(txResult.nextJti, txResult.user.id);

    const accessToken = signAccessToken(
      {
        id: txResult.user.id,
        email: txResult.user.email,
        role: txResult.user.role,
        jti: txResult.nextJti,
      },
      this.env.JWT_SECRET,
      this.env.JWT_EXPIRES_IN,
    );

    await recordSecurityAudit(this.db, {
      userId: txResult.user.id,
      eventType: 'token_refreshed',
      ipAddress,
      userAgent,
      metadata: { sessionId: txResult.sessionId },
    });

    return {
      accessToken,
      refreshToken: txResult.nextRefreshToken,
      sessionId: txResult.sessionId,
      jti: txResult.nextJti,
      expiresAt: txResult.nextExpiry,
      user: txResult.user,
    };
  }

  async revokeByRefreshTokenOrJti(params: {
    rawRefreshToken?: string;
    jti?: string;
    userId?: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<void> {
    let targetRows: Array<{ id: string; userId: string; tokenJti: string }> = [];

    if (params.rawRefreshToken) {
      const rtHash = hashRefreshToken(params.rawRefreshToken);
      targetRows = await this.db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.refreshTokenHash, rtHash), isNull(userSessions.revokedAt)))
        .returning({
          id: userSessions.id,
          userId: userSessions.userId,
          tokenJti: userSessions.tokenJti,
        });
    } else if (params.jti) {
      targetRows = await this.db
        .update(userSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(userSessions.tokenJti, params.jti), isNull(userSessions.revokedAt)))
        .returning({
          id: userSessions.id,
          userId: userSessions.userId,
          tokenJti: userSessions.tokenJti,
        });
    }

    if (params.jti) {
      await this.markJtiRevoked(params.jti);
    }
    await Promise.all(targetRows.map((row) => this.markJtiRevoked(row.tokenJti)));

    const resolvedUserId = params.userId ?? targetRows[0]?.userId ?? null;
    if (resolvedUserId) {
      await recordSecurityAudit(this.db, {
        userId: resolvedUserId,
        eventType: 'logout',
        ipAddress: params.ipAddress,
        userAgent: params.userAgent,
      });
    }
  }

  async revokeSessionById(params: {
    sessionId: string;
    userId: string;
    ipAddress?: string;
    userAgent?: string;
  }): Promise<boolean> {
    const [updated] = await this.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(userSessions.id, params.sessionId),
          eq(userSessions.userId, params.userId),
          isNull(userSessions.revokedAt),
        ),
      )
      .returning({ id: userSessions.id, tokenJti: userSessions.tokenJti });

    if (!updated) return false;

    await this.markJtiRevoked(updated.tokenJti);
    await recordSecurityAudit(this.db, {
      userId: params.userId,
      eventType: 'session_revoked',
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: { sessionId: updated.id },
    });
    return true;
  }

  async revokeAllForUser(
    userId: string,
    eventType: string,
    ipAddress?: string,
    userAgent?: string,
  ): Promise<number> {
    const updated = await this.db
      .update(userSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(userSessions.userId, userId), isNull(userSessions.revokedAt)))
      .returning({ tokenJti: userSessions.tokenJti });

    await Promise.all(updated.map((row) => this.markJtiRevoked(row.tokenJti)));
    await recordSecurityAudit(this.db, {
      userId,
      eventType,
      ipAddress,
      userAgent,
      metadata: { revokedCount: updated.length },
    });
    return updated.length;
  }

  async listUserSessions(userId: string, currentJti?: string): Promise<UserSessionDto[]> {
    const rows = await this.db
      .select()
      .from(userSessions)
      .where(
        and(
          eq(userSessions.userId, userId),
          isNull(userSessions.revokedAt),
          sql`${userSessions.expiresAt} > NOW()`,
        ),
      )
      .orderBy(desc(userSessions.lastSeenAt))
      .limit(20);

    return rows.map((row) => ({
      id: row.id,
      deviceLabel: row.deviceLabel,
      ipAddress: maskIpAddress(row.ipAddress),
      isCurrent: Boolean(currentJti && row.tokenJti === currentJti),
      expiresAt: row.expiresAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      lastSeenAt: row.lastSeenAt.toISOString(),
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

export async function listSecurityAuditLogs(
  db: AppDatabase,
  limit = 60,
): Promise<SecurityAuditLogDto[]> {
  const rows = await db
    .select()
    .from(securityAuditLogs)
    .orderBy(desc(securityAuditLogs.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    userId: r.userId ?? null,
    eventType: r.eventType,
    ipAddress: r.ipAddress ?? null,
    userAgent: r.userAgent ?? null,
    metadataJson: r.metadataJson ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}
