declare module 'sodium-native' {
  export const crypto_pwhash_STRBYTES: number;
  export function crypto_pwhash_str_verify_async(
    encoded: Buffer,
    password: Buffer,
    callback: (error: Error | null, matches: boolean) => void,
  ): void;
}
