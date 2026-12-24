import argon2 from 'argon2';

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB — OWASP minimum safe cost that avoids 512MB container OOM
  timeCost: 2,
  parallelism: 1,
} as const;

let cachedDummyHash: string | null = null;

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, ARGON2_OPTIONS);
}

export async function verifyPassword(hash: string, plainPassword: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plainPassword);
  } catch {
    return false;
  }
}

export async function runConstantTimeDummyVerify(plainPassword: string): Promise<void> {
  if (!cachedDummyHash) {
    cachedDummyHash = await hashPassword('dummy-constant-time-sentinel-value');
  }
  await verifyPassword(cachedDummyHash, plainPassword);
}
