import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { USER_ROLES, type UserRole } from '@krikbuzz/shared';

const JWT_ISSUER = 'krikbuzz-live';
const JWT_AUDIENCE = 'krikbuzz-api';

const tokenPayloadSchema = z.object({
  sub: z.uuid(),
  email: z.email(),
  role: z.enum(USER_ROLES),
  jti: z.string().min(8).optional(),
});

export interface AuthUserClaims {
  id: string;
  email: string;
  role: UserRole;
  jti?: string;
}

export function signAccessToken(
  user: AuthUserClaims,
  jwtSecret: string,
  expiresIn: string,
): string {
  const jti = user.jti ?? crypto.randomUUID();
  return jwt.sign(
    {
      sub: user.id,
      email: user.email,
      role: user.role,
      jti,
    },
    jwtSecret,
    {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      expiresIn: expiresIn as jwt.SignOptions['expiresIn'],
    },
  );
}

export function verifyAccessToken(token: string, jwtSecret: string): AuthUserClaims | null {
  try {
    const decoded = jwt.verify(token, jwtSecret, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    const parsed = tokenPayloadSchema.safeParse(decoded);
    if (!parsed.success) return null;
    return {
      id: parsed.data.sub,
      email: parsed.data.email,
      role: parsed.data.role,
      ...(parsed.data.jti ? { jti: parsed.data.jti } : {}),
    };
  } catch {
    return null;
  }
}
