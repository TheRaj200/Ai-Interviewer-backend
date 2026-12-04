import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { encryptCredential, decryptCredential, parseKeyring } from '../src/infrastructure/encryption/credentials.js';

describe('Credential encryption', () => {
  const ring = parseKeyring(JSON.stringify({ 1: randomBytes(32).toString('base64'), 2: randomBytes(32).toString('base64') }), 2);
  it('round trips with random nonces and current key version', () => {
    const a = encryptCredential('test-key', 'user-a', ring);
    const b = encryptCredential('test-key', 'user-a', ring);
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.keyVersion).toBe(2);
    expect(decryptCredential(a, 'user-a', ring)).toBe('test-key');
  });
  it('rejects a different owner and modified ciphertext', () => {
    const a = encryptCredential('test-key', 'user-a', ring);
    const bytes = Buffer.from(a.ciphertext, 'base64');
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    expect(() => decryptCredential(a, 'user-b', ring)).toThrow();
    expect(() => decryptCredential({ ...a, ciphertext: bytes.toString('base64') }, 'user-a', ring)).toThrow();
    expect(() => decryptCredential({ ...a, keyVersion: 1 }, 'user-a', ring)).toThrow();
  });
  it('rejects invalid keyrings', () => {
    expect(() => parseKeyring('{}', 1)).toThrow();
    expect(() => parseKeyring('{"1":"bad"}', 1)).toThrow();
  });
});
