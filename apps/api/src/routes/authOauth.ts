import crypto from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { FastifyPluginAsync } from 'fastify';
import type { UserRole } from '@krikbuzz/shared';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/client.js';
import { users } from '../db/schema.js';
import { AppError } from '../lib/errors.js';
import { setRefreshCookie, shouldUseSecureCookies } from './auth.js';
import { recordSecurityAudit, type SessionService } from '../services/securityService.js';

const OAUTH_STATE_COOKIE = 'krikbuzz_oauth';

export interface GoogleProfileClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  avatarUrl: string | null;
}

export interface GoogleOAuthClient {
  isConfigured(): boolean;
  buildAuthorizationUrl(params: { state: string; codeChallenge: string }): string;
  exchangeCodeForProfile(params: {
    code: string;
    codeVerifier: string;
  }): Promise<GoogleProfileClaims>;
}

export class LiveGoogleOAuthClient implements GoogleOAuthClient {
  constructor(private readonly env: AppEnv) {}

  isConfigured(): boolean {
    return (
      this.env.GOOGLE_CLIENT_ID.trim().length > 0 && this.env.GOOGLE_CLIENT_SECRET.trim().length > 0
    );
  }

  buildAuthorizationUrl(params: { state: string; codeChallenge: string }): string {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', this.env.GOOGLE_CLIENT_ID);
    url.searchParams.set('redirect_uri', this.env.GOOGLE_REDIRECT_URI);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', params.state);
    url.searchParams.set('code_challenge', params.codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('prompt', 'select_account');
    return url.toString();
  }

  async exchangeCodeForProfile(params: {
    code: string;
    codeVerifier: string;
  }): Promise<GoogleProfileClaims> {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code: params.code,
        client_id: this.env.GOOGLE_CLIENT_ID,
        client_secret: this.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: this.env.GOOGLE_REDIRECT_URI,
        grant_type: 'authorization_code',
        code_verifier: params.codeVerifier,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!tokenRes.ok) {
      throw new AppError(401, 'OAUTH_EXCHANGE_FAILED', 'Google authorization exchange failed');
    }

    const tokenJson = (await tokenRes.json()) as { id_token?: string };
    if (!tokenJson.id_token) {
      throw new AppError(401, 'OAUTH_NO_ID_TOKEN', 'Google response did not include an id_token');
    }

    const infoUrl = new URL('https://oauth2.googleapis.com/tokeninfo');
    infoUrl.searchParams.set('id_token', tokenJson.id_token);

    const verifyRes = await fetch(infoUrl.toString(), { signal: AbortSignal.timeout(8000) });
    if (!verifyRes.ok) {
      throw new AppError(401, 'OAUTH_VERIFY_FAILED', 'Failed to verify Google identity token');
    }

    const info = (await verifyRes.json()) as {
      aud?: string;
      sub?: string;
      email?: string;
      email_verified?: string | boolean;
      name?: string;
      picture?: string;
    };

    if (info.aud !== this.env.GOOGLE_CLIENT_ID || !info.sub || !info.email) {
      throw new AppError(401, 'OAUTH_AUDIENCE_MISMATCH', 'Google token validation failed');
    }

    const verified = info.email_verified === true || info.email_verified === 'true';
    if (!verified) {
      throw new AppError(
        403,
        'OAUTH_EMAIL_UNVERIFIED',
        'Google account email must be verified before signing in',
      );
    }

    return {
      sub: info.sub,
      email: info.email.trim().toLowerCase(),
      emailVerified: true,
      name: (info.name ?? info.email.split('@')[0] ?? 'Cricket Fan').trim().slice(0, 60),
      avatarUrl: typeof info.picture === 'string' ? info.picture : null,
    };
  }
}

export interface GoogleOAuthRouteDeps {
  db: AppDatabase;
  env: AppEnv;
  sessionService: SessionService;
  oauthClient?: GoogleOAuthClient;
}

export function createGoogleOAuthRoutes(deps: GoogleOAuthRouteDeps): FastifyPluginAsync {
  const oauthClient = deps.oauthClient ?? new LiveGoogleOAuthClient(deps.env);

  return async (fastify) => {
    await Promise.resolve();

    fastify.get('/api/auth/google/status', async (_request, reply) => {
      return reply.status(200).send({
        enabled: oauthClient.isConfigured(),
        redirectUri: deps.env.GOOGLE_REDIRECT_URI,
      });
    });

    fastify.get('/api/auth/google', async (request, reply) => {
      if (!oauthClient.isConfigured()) {
        throw new AppError(
          503,
          'OAUTH_NOT_CONFIGURED',
          'Google OAuth 2.0 is not configured yet. Provide GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.',
        );
      }

      const state = crypto.randomBytes(24).toString('base64url');
      const codeVerifier = crypto.randomBytes(32).toString('base64url');
      const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

      reply.setCookie(OAUTH_STATE_COOKIE, JSON.stringify({ state, codeVerifier }), {
        signed: true,
        httpOnly: true,
        sameSite: 'lax',
        secure: shouldUseSecureCookies(deps.env, request),
        path: '/api/auth/google',
        maxAge: 600,
      });

      const redirectUrl = oauthClient.buildAuthorizationUrl({ state, codeChallenge });
      return reply.redirect(redirectUrl);
    });

    fastify.get<{ Querystring: { code?: string; state?: string; error?: string } }>(
      '/api/auth/google/callback',
      async (request, reply) => {
        if (!oauthClient.isConfigured()) {
          throw new AppError(503, 'OAUTH_NOT_CONFIGURED', 'Google OAuth 2.0 is not configured');
        }

        const rawSigned = request.cookies[OAUTH_STATE_COOKIE];
        reply.clearCookie(OAUTH_STATE_COOKIE, {
          httpOnly: true,
          sameSite: 'lax',
          secure: shouldUseSecureCookies(deps.env, request),
          path: '/api/auth/google',
        });

        if (request.query.error) {
          throw new AppError(401, 'OAUTH_DENIED', 'Google sign-in was cancelled or denied');
        }

        if (!rawSigned || !request.query.code || !request.query.state) {
          throw new AppError(400, 'OAUTH_INVALID_CALLBACK', 'Missing OAuth state or code');
        }

        const unsigned = request.unsignCookie(rawSigned);
        if (!unsigned.valid || !unsigned.value) {
          throw new AppError(401, 'OAUTH_BAD_STATE_COOKIE', 'Invalid OAuth state signature');
        }

        let parsedCookie: { state?: string; codeVerifier?: string };
        try {
          parsedCookie = JSON.parse(unsigned.value) as { state?: string; codeVerifier?: string };
        } catch {
          throw new AppError(401, 'OAUTH_BAD_STATE_COOKIE', 'Malformed OAuth state cookie');
        }

        if (!parsedCookie.state || !parsedCookie.codeVerifier) {
          throw new AppError(401, 'OAUTH_BAD_STATE_COOKIE', 'Incomplete OAuth state payload');
        }

        const expectedBuf = Buffer.from(parsedCookie.state, 'utf8');
        const actualBuf = Buffer.from(request.query.state, 'utf8');
        if (
          expectedBuf.length !== actualBuf.length ||
          !crypto.timingSafeEqual(expectedBuf, actualBuf)
        ) {
          throw new AppError(401, 'OAUTH_STATE_MISMATCH', 'OAuth CSRF state check failed');
        }

        const profile = await oauthClient.exchangeCodeForProfile({
          code: request.query.code,
          codeVerifier: parsedCookie.codeVerifier,
        });

        if (!profile.emailVerified) {
          throw new AppError(403, 'OAUTH_EMAIL_UNVERIFIED', 'Verified email required');
        }

        let userRow: { id: string; email: string; name: string; role: string } | undefined;
        let auditEvent: 'oauth_login' | 'oauth_linked' = 'oauth_login';

        const [bySub] = await deps.db
          .select({
            id: users.id,
            email: users.email,
            name: users.name,
            role: users.role,
          })
          .from(users)
          .where(eq(users.googleSub, profile.sub))
          .limit(1);

        if (bySub) {
          userRow = bySub;
        } else {
          const [byEmail] = await deps.db
            .select({
              id: users.id,
              email: users.email,
              name: users.name,
              role: users.role,
            })
            .from(users)
            .where(eq(users.email, profile.email))
            .limit(1);

          if (byEmail) {
            const [linked] = await deps.db
              .update(users)
              .set({
                googleSub: profile.sub,
                avatarUrl: profile.avatarUrl,
                updatedAt: new Date(),
              })
              .where(eq(users.id, byEmail.id))
              .returning({
                id: users.id,
                email: users.email,
                name: users.name,
                role: users.role,
              });
            userRow = linked;
            auditEvent = 'oauth_linked';
          } else {
            const [created] = await deps.db
              .insert(users)
              .values({
                email: profile.email,
                passwordHash: null,
                googleSub: profile.sub,
                avatarUrl: profile.avatarUrl,
                name: profile.name,
                role: 'fan', // New OAuth users are always created as fan
              })
              .returning({
                id: users.id,
                email: users.email,
                name: users.name,
                role: users.role,
              });
            userRow = created;
          }
        }

        if (!userRow) {
          throw new AppError(500, 'OAUTH_USER_ERROR', 'Unable to resolve user account');
        }

        const session = await deps.sessionService.createSession({
          user: {
            id: userRow.id,
            email: userRow.email,
            role: userRow.role as UserRole,
          },
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
        });

        await recordSecurityAudit(deps.db, {
          userId: userRow.id,
          eventType: auditEvent,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
          metadata: { sessionId: session.sessionId },
        });

        setRefreshCookie(reply, session.refreshToken, deps.env, request);

        // Redirect cleanly to Main Dashboard without placing access tokens in URL query parameters
        const configuredOrigins = deps.env.CORS_ORIGIN.split(',')
          .map((o) => o.trim().replace(/\/+$/, ''))
          .filter(Boolean);
        const renderExternal = deps.env.RENDER_EXTERNAL_URL.trim().replace(/\/+$/, '');
        const firstOrigin =
          renderExternal &&
          (!configuredOrigins[0] || configuredOrigins[0] === 'http://localhost:5173')
            ? renderExternal
            : configuredOrigins[0] || 'http://localhost:5173';
        return reply.redirect(`${firstOrigin}/`);
      },
    );
  };
}
