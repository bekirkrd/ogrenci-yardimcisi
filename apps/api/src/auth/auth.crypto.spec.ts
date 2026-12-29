import { createHash } from 'node:crypto';
import {
  decryptSensitiveValue,
  encryptSensitiveValue,
  generateTotpSecret,
  hashSecret,
  verifyTotp,
} from './auth.crypto';

describe('authentication cryptography', () => {
  const previousKey = process.env.AUTH_ENCRYPTION_KEY;

  beforeEach(() => {
    process.env.AUTH_ENCRYPTION_KEY =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  });

  afterAll(() => {
    if (previousKey === undefined) {
      delete process.env.AUTH_ENCRYPTION_KEY;
    } else {
      process.env.AUTH_ENCRYPTION_KEY = previousKey;
    }
  });

  it('stores opaque tokens as one-way SHA-256 digests', () => {
    expect(hashSecret('opaque-token')).toBe(
      createHash('sha256').update('opaque-token').digest('hex'),
    );
    expect(hashSecret('opaque-token')).not.toBe('opaque-token');
  });

  it('encrypts outbox and MFA data with authenticated encryption', () => {
    const cleartext = 'mail token payload';
    const encrypted = encryptSensitiveValue(cleartext);

    expect(encrypted).not.toContain(cleartext);
    expect(decryptSensitiveValue(encrypted)).toBe(cleartext);
  });

  it('generates standards-compatible TOTP secrets and verifies RFC 6238 codes', () => {
    expect(generateTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(
      verifyTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '287082', 59_000),
    ).toBe(1);
    expect(
      verifyTotp('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', '000000', 59_000),
    ).toBeNull();
  });
});
