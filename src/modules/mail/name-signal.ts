import { assessSpelling, numberedWords, transitionScore } from "./name-spelling.js";
import { isNumberedIdentifier, numericToken } from "./number-pattern.js";

/**
 * Count boundaries between numeric and alphabetic runs after separators are removed.
 * A suffix such as a year contributes one boundary regardless of its length, whereas
 * an opaque identifier commonly alternates through several short runs.
 */
function countBoundaries(value: string): number {
  let count = 0;
  for (let index = 1; index < value.length; index++) {
    const wasDigit = value.charCodeAt(index - 1) <= 57;
    const isDigit = value.charCodeAt(index) <= 57;
    if (isDigit !== wasDigit) {
      count++;
    }
  }
  return count;
}

/**
 * Score the untagged spelling without changing the recipient used by the application.
 * Keep the original boundaries for business identifiers, and use a compact view only
 * for token recognition. Non-ASCII input has no support in this vocabulary.
 */
export function generated(base: string): boolean {
  if (!/^[A-Za-z0-9._-]{10,64}$/.test(base)) {
    return false;
  }
  const lower = base.toLowerCase();
  const value = lower.replace(/[._-]/g, "");
  if (value.length < 10) {
    return false;
  }

  const stem = value.replace(/[0-9]/g, "");
  const digits = value.length - stem.length;
  const distinct = new Set(value).size;
  if (!stem) {
    return numericToken(lower, value, distinct);
  }
  const joined = lower === value;
  const changes = countBoundaries(value);
  if (isNumberedIdentifier(lower, value, digits, changes)) {
    return false;
  }

  const hex = /^[0-9a-f]+$/.test(value);
  if (distinct < 6) {
    return distinct === 5 && hex && joined && changes >= 4 && digits >= 2;
  }
  if (hex) {
    const internalLetters = joined && digits >= 3 && changes === 2 && /^[0-9]/.test(value);
    const mixed =
      joined && ((digits >= 2 && changes >= 3) || (digits === 1 && changes === 2 && distinct >= 7));
    const diverse =
      (value.length >= 12 || (joined && distinct >= 7)) && digits >= 3 && changes >= 2;
    if (internalLetters || (stem.length >= 2 && (mixed || diverse))) {
      return true;
    }
  }

  if (stem.length >= 6 && digits >= 2 && changes >= 2) {
    const { ordinary, unusual } = numberedWords(value);
    if (ordinary) {
      return false;
    }
    if (unusual && joined && distinct >= 8 && (changes >= 3 || stem.length >= 8)) {
      return true;
    }
  }
  if (stem.length >= 3 && digits >= 3 && changes >= 5) {
    return true;
  }
  if (stem.length < 8) {
    if (stem.length >= 3 && digits >= 2 && changes >= 4) {
      return true;
    }
    return stem.length >= 5 && changes === 3 && transitionScore(stem) > 2 * stem.length;
  }

  return assessSpelling({ base, stem, digits, distinct, changes, joined });
}
