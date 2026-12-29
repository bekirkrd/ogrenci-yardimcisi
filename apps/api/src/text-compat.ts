import mapping from './glibc-2-41.json';

// The two strings in each pair are aligned by Unicode scalar, not UTF-16 unit.
// Captured from PostgreSQL 16 en_US.utf8, glibc 2.41. No account data.
const values = Array.from(mapping.lower[1]);
const lower = new Map(
  Array.from(mapping.lower[0], (ch, index) => [ch, values[index]] as const),
);

export function searchKey(text: string): string {
  return Array.from(text, (ch) => lower.get(ch) ?? ch).join('');
}

export function useSearchView(): boolean {
  return (
    process.env.NODE_ENV === 'test' && process.env.ICU_COMPAT_SEARCH === '1'
  );
}

// Keep account identity distinct from display-name matching and locale rules.
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
