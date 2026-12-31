/**
 * Recognize plausible date-shaped identifiers using independent ranges
 * for year, month and day. This spelling heuristic allows days through 31
 * in every month and must never be used to validate a calendar date.
 */
function dateParts(year: string, month: string, day: string): boolean {
  return (
    year >= "1900" && year <= "2099" && month >= "01" && month <= "12" && day >= "01" && day <= "31"
  );
}

/**
 * Identify plausible calendar blocks separately from arbitrary digit runs. A compact date
 * in a personal address should not count as a generated token on its own.
 */
function dateBlocks(value: string): boolean {
  if (value.length % 8 !== 0) return false;
  for (let offset = 0; offset < value.length; offset += 8) {
    const part = value.slice(offset, offset + 8);
    if (
      !dateParts(part.slice(0, 4), part.slice(4, 6), part.slice(6)) &&
      !dateParts(part.slice(4), part.slice(2, 4), part.slice(0, 2))
    )
      return false;
  }
  return true;
}

/**
 * Check long digit runs for diverse pairs after excluding common dates
 * and pairs of phone-sized groups. Repeated or neighboring digits reduce
 * the evidence for a generated token. Keep the recipient unchanged.
 */
export function numericToken(base: string, value: string, distinct: number): boolean {
  if (
    value.length < 20 ||
    distinct < 7 ||
    dateBlocks(value) ||
    dateBlocks(value.slice(0, 8)) ||
    dateBlocks(value.slice(-8))
  ) {
    return false;
  }
  const groups = base.split(/[._-]+/).filter(Boolean);
  if (groups.length === 2 && groups.every((group) => group.length >= 7 && group.length <= 15)) {
    return false;
  }
  const seen = new Set<string>();
  let adjacent = 0;
  for (let i = 1; i < value.length; i++) {
    seen.add(value.slice(i - 1, i + 1));
    if (Math.abs(value.charCodeAt(i) - value.charCodeAt(i - 1)) <= 1) {
      adjacent++;
    }
  }
  return 5 * adjacent < 3 * (value.length - 1) && 5 * seen.size >= 3 * (value.length - 1);
}

/**
 * Recognize initials followed by a surname and numbered department codes before
 * testing the hexadecimal alphabet. A two-letter branch can live entirely in a–f,
 * which otherwise makes its staff identifiers look like machine tokens.
 */
export function isNumberedIdentifier(
  base: string,
  value: string,
  digits: number,
  changes: number,
): boolean {
  switch (changes) {
    case 1:
      return digits <= 6 && /^[a-z][._-][a-z]+[._-]?[0-9]{1,6}$/.test(base);
    case 3:
      return (
        digits >= 7 && /^[a-z]{2,4}[._-]?[0-9]{2,6}[._-]?[a-z]{2,4}[._-]?[0-9]{5,10}$/.test(base)
      );
    case 5:
      return digits >= 6 && /^(?:[a-z]{2,4}[0-9]{2,6}){3}$/.test(value);
    default:
      return false;
  }
}
