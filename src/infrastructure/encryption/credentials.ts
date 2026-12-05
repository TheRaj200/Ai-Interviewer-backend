import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export type EncryptedCredential = { ciphertext: string; nonce: string; authTag: string; keyVersion: number };
export type Keyring = { current: number; keys: ReadonlyMap<number, Buffer> };

export function parseKeyring(raw: string, current: number): Keyring {
  const input: unknown = JSON.parse(raw);
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid keyring');
  const keys = new Map<number, Buffer>();
  for (const [version, value] of Object.entries(input)) {
    if (!/^[1-9][0-9]*$/.test(version) || !Number.isSafeInteger(Number(version)) || typeof value !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(value)) throw new Error('Invalid encryption key');
    const key = Buffer.from(value, 'base64');
    if (key.length !== 32 || key.toString('base64') !== value) throw new Error('Invalid encryption key');
    keys.set(Number(version), key);
  }
  if (!keys.has(current)) throw new Error('Current encryption key missing');
  return { current, keys };
}

function aad(userId: string, version: number, provider: 'gemini'|'groq') {
  return Buffer.from(JSON.stringify([provider, userId, version]));
}

export function encryptCredential(value: string, userId: string, ring: Keyring, provider: 'gemini'|'groq'='gemini'): EncryptedCredential {
  const key = ring.keys.get(ring.current);
  if (!key) throw new Error('Encryption key missing');
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad(userId, ring.current,provider));
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return { ciphertext: ciphertext.toString('base64'), nonce: nonce.toString('base64'), authTag: cipher.getAuthTag().toString('base64'), keyVersion: ring.current };
}

export function decryptCredential(value: EncryptedCredential, userId: string, ring: Keyring, provider: 'gemini'|'groq'='gemini'): string {
  const key = ring.keys.get(value.keyVersion);
  if (!key) throw new Error('Encryption key missing');
  const nonce = Buffer.from(value.nonce, 'base64');
  const tag = Buffer.from(value.authTag, 'base64');
  if (nonce.length !== 12 || tag.length !== 16) throw new Error('Invalid encrypted credential');
  const decipher = createDecipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
  decipher.setAAD(aad(userId, value.keyVersion,provider));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'base64')), decipher.final()]).toString('utf8');
}
