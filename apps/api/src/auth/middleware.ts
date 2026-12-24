import type {
  FastifyReply,
  FastifyRequest,
  HookHandlerDoneFunction,
  preHandlerHookHandler,
} from 'fastify';
import type { UserRole } from '@krikbuzz/shared';
import { AppError } from '../lib/errors.js';
import { verifyAccessToken, type AuthUserClaims } from './jwt.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUserClaims;
  }
}

export interface AuthGuardOptions {
  isTokenJtiActive?: (jti: string | undefined) => Promise<boolean>;
  onRoleDenied?: (request: FastifyRequest, requiredRoles: readonly UserRole[]) => void;
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader) return null;
  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2) return null;
  const [scheme, token] = parts;
  if (!scheme || !token || scheme.toLowerCase() !== 'bearer') return null;
  return token;
}

export function createAuthGuards(
  jwtSecret: string,
  options: AuthGuardOptions = {},
): {
  authenticate: preHandlerHookHandler;
  requireRole: (...roles: readonly UserRole[]) => preHandlerHookHandler;
} {
  const authenticate: preHandlerHookHandler = (
    request: FastifyRequest,
    _reply: FastifyReply,
    done: HookHandlerDoneFunction,
  ): void => {
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      done(new AppError(401, 'UNAUTHORIZED', 'Authentication token is required'));
      return;
    }

    const claims = verifyAccessToken(token, jwtSecret);
    if (!claims) {
      done(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired authentication token'));
      return;
    }

    if (!options.isTokenJtiActive) {
      request.authUser = claims;
      done();
      return;
    }

    void options
      .isTokenJtiActive(claims.jti)
      .then((active) => {
        if (!active) {
          done(new AppError(401, 'UNAUTHORIZED', 'Session has been revoked or expired'));
          return;
        }
        request.authUser = claims;
        done();
      })
      .catch((err: unknown) => {
        done(err instanceof Error ? err : new Error('Session verification failed'));
      });
  };

  const requireRole = (...roles: readonly UserRole[]): preHandlerHookHandler => {
    return (request: FastifyRequest, _reply: FastifyReply, done: HookHandlerDoneFunction): void => {
      if (!request.authUser) {
        done(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
        return;
      }
      if (!roles.includes(request.authUser.role)) {
        options.onRoleDenied?.(request, roles);
        done(new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this operation'));
        return;
      }
      done();
    };
  };

  return { authenticate, requireRole };
}
