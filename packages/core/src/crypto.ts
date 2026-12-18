import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';

const ALGO = 'aes-256-gcm';

function derive(secret: string): Buffer {
  return scryptSync(secret, 'nomite-v1', 32);
}

/** Chiffre un token (AES-256-GCM). Format : iv:tag:donnees, tout en base64. */
export function encryptSecret(plain: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, derive(secret), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join(':');
}

export function decryptSecret(payload: string, secret: string): string {
  const [ivB64, tagB64, dataB64] = payload.split(':');
  if (!ivB64 || !tagB64 || !dataB64) throw new Error('secret malforme');
  const decipher = createDecipheriv(ALGO, derive(secret), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

/** Apercu sans secret : quatre caracteres, des points, quatre caracteres. */
export function maskToken(token: string): string {
  if (token.length <= 10) return '****';
  return token.slice(0, 4) + '****' + token.slice(-4);
}
