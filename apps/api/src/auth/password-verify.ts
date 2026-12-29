import argon2 from 'argon2';
import {
  crypto_pwhash_STRBYTES,
  crypto_pwhash_str_verify_async,
} from 'sodium-native';

// Restrict the native C-string adapter to the application's canonical PHC format.
// Other stored parameters still use the original verifier without truncation.
const canonical =
  /^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/;

export async function verifyPassword(stored: string, password: string) {
  if (!canonical.test(stored) || stored.length >= crypto_pwhash_STRBYTES)
    return argon2.verify(stored, password);
  const encoded = Buffer.alloc(crypto_pwhash_STRBYTES);
  encoded.write(stored, 'ascii');
  const bytes = Buffer.from(password, 'utf8');
  try {
    // Resolve in the caller's JS context, including isolated test contexts.
    return await new Promise<boolean>((resolve, reject) => {
      crypto_pwhash_str_verify_async(encoded, bytes, (error, matches) => {
        if (error) reject(error);
        else resolve(matches === true);
      });
    });
  } finally {
    bytes.fill(0);
    encoded.fill(0);
  }
}
