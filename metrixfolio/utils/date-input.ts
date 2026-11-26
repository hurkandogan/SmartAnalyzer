/**
 * Formats user-typed EU date input into DD.MM.YYYY as they type.
 * Accepts digits, dots, slashes, or dashes.
 */
export function formatEuDateInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}.${digits.slice(2)}`;
  return `${digits.slice(0, 2)}.${digits.slice(2, 4)}.${digits.slice(4)}`;
}

/**
 * Converts ISO YYYY-MM-DD (or already DD.MM.YYYY) into DD.MM.YYYY for display/input.
 */
export function isoToEuDate(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (isoMatch) {
    return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
  }
  return trimmed;
}

/**
 * Converts DD.MM.YYYY (or YYYY-MM-DD) into ISO YYYY-MM-DD for Firestore storage.
 */
export function euDateToIso(value?: string | null): string {
  if (!value) return '';
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const euMatch = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(trimmed);
  if (euMatch) {
    const [, dd, mm, yyyy] = euMatch;
    return `${yyyy}-${mm}-${dd}`;
  }
  return trimmed;
}
