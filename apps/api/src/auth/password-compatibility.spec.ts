import argon2 from 'argon2';
import { verifyPassword as verify } from './password-verify';
import { PASSWORD_HASH_OPTIONS } from './auth.service';

describe('stored Argon2id compatibility', () => {
  it.each(['Türkçe uzun parola 🔐', 'abc\u0000def'])(
    'preserves complete password bytes %#',
    async (password) => {
      const stored = await argon2.hash(password, PASSWORD_HASH_OPTIONS);
      expect(stored).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$/);
      expect(await verify(stored, password)).toBe(true);
      expect(await verify(stored, password.slice(0, 3))).toBe(false);
      expect(await verify(stored, password + 'x')).toBe(false);
    },
    15000,
  );
});
