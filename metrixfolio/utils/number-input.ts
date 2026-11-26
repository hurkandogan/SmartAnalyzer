/**
 * Normalizes decimal input so users on German/Turkish keyboards (or mobile)
 * can type `,` or `.`, or even paste formatted numbers like "155.351,84".
 */
export function normalizeDecimalInput(raw: string, allowNegative = false): string {
  if (!raw) return '';
  let str = raw.trim().replace(/\s+/g, '');

  // Handle pasted German/European formatted numbers like "155.351,84"
  if (str.includes('.') && str.includes(',')) {
    const lastDot = str.lastIndexOf('.');
    const lastComma = str.lastIndexOf(',');
    if (lastComma > lastDot) {
      // European format: dots are thousands separators, comma is decimal
      str = str.replace(/\./g, '').replace(',', '.');
    } else {
      // US format: commas are thousands separators, dot is decimal
      str = str.replace(/,/g, '');
    }
  } else {
    // Convert any typed comma directly to a dot
    str = str.replace(/,/g, '.');
  }

  // Keep optional leading minus sign
  const isNegative = allowNegative && str.startsWith('-');
  str = str.replace(/[^0-9.]/g, '');

  // Keep only the first decimal dot
  const firstDot = str.indexOf('.');
  if (firstDot !== -1) {
    str =
      str.slice(0, firstDot + 1) + str.slice(firstDot + 1).replace(/\./g, '');
  }

  return isNegative ? `-${str}` : str;
}

export function parseLocaleNumber(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  if (!raw) return 0;
  const normalized = normalizeDecimalInput(String(raw), true);
  const parsed = parseFloat(normalized);
  return isNaN(parsed) ? 0 : parsed;
}
