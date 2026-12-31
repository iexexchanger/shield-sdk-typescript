import { transitions, pairs as pairsTable, triples, observed } from "./generated/mail-grammar.js";

/**
 * Look up observed three-letter groups without scanning the grammar for
 * each candidate. The generated vocabulary is common to both SDKs.
 */
const known = new Set(observed.split(" "));

/**
 * Frequent groups provide stronger spelling evidence than a single
 * observed occurrence. Keep the two vocabulary tests independent.
 */
const frequent = new Set(triples.split(" "));

/**
 * Consider simplified transliteration when a single sound spans two characters. This copy
 * can only reduce suspicion and must never affect mailbox equality or delivery.
 */
export function transitionScore(stem: string): number {
  const original = spellingScore(stem);
  const folded = stem.replace(/([crsd])z|([csktpgzw])h/g, "$1$2").replace(/qu/g, "ku");
  return folded === stem ? original : Math.min(original, spellingScore(folded));
}

/**
 * Decode pair weights stored as bytes with an offset of 64. Exclude the most unusual
 * boundary because a first and last name may be concatenated without a separator.
 */
function spellingScore(stem: string): number {
  let total = 0;
  let largest = 0;
  let consonants = 0;
  for (let i = 0; i < stem.length; i++) {
    /*
     * Repeated letters do not create a new consonant transition. A sustained run still
     * contributes evidence even when each adjacent pair is common.
     */
    if ("aeiouy".includes(stem.charAt(i))) {
      consonants = 0;
    } else if (i === 0 || stem[i] !== stem[i - 1]) {
      consonants++;
      if (stem.length >= 8 && consonants > 2) {
        /*
         * A run starting at the beginning cannot span a boundary between words. Give that evidence
         * more weight than an internal consonant run.
         */
        total += consonants === i + 1 ? 8 : 4;
      }
    }
    if (i === 0) {
      continue;
    }
    const row = stem.charCodeAt(i - 1) - 97;
    const column = stem.charCodeAt(i) - 97;
    const weight = transitions.charCodeAt(row * 26 + column) - 64;
    total += weight;
    largest = Math.max(largest, weight);
  }
  return total - largest;
}

/**
 * Measure pairs within words only, using the shared SDK dictionary. A number between words
 * cannot create an artificial transition from the first word to the next.
 */
function pairEvidence(words: readonly string[]): {
  total: number;
  common: number;
  unseen: number;
  weight: number;
  trigram: boolean;
  supported: number;
} {
  let total = 0;
  let common = 0;
  let unseen = 0;
  let weight = 0;
  let supported = 0;
  let trigram = false;
  for (const word of words) {
    for (let i = 1; i < word.length; i++) {
      const index = (word.charCodeAt(i - 1) - 97) * 26 + word.charCodeAt(i) - 97;
      total++;
      weight += transitions.charCodeAt(index) - 64;
      if (pairsTable[index] === "2") {
        common++;
      }
      if (pairsTable[index] === "0") {
        unseen++;
      }
      if (i >= 2) {
        const group = word.slice(i - 2, i + 1);
        if (known.has(group)) {
          supported++;
        }
        trigram ||= frequent.has(group);
      }
    }
  }
  return { total, common, unseen, weight, trigram, supported };
}

/**
 * Distinguish readable numbered words from tokens with unusual internal pairs. Defer
 * borderline cases to scoring the complete local part.
 */
export function numberedWords(value: string): { ordinary: boolean; unusual: boolean } {
  const words = value.match(/[a-z]+/g) ?? [];
  if (words.length < 2) {
    return { ordinary: false, unusual: false };
  }

  const { total, common, unseen, weight, trigram } = pairEvidence(words);
  const readable = words.every(
    (word) => word.length >= 3 && /[aeiouy]/.test(word) && transitionScore(word) <= 0,
  );
  const consonants = words.some((word) => word.length >= 4 && !/[aeiouy]/.test(word));
  const familiar = unseen <= 1 || weight <= -total || (trigram && weight <= 0);
  const rare = unseen >= 2 || (unseen > 0 && weight > 2 * total);
  return {
    ordinary: readable && 2 * common >= total && familiar,
    unusual: consonants || (!trigram && rare),
  };
}

/**
 * Preserve surnames such as McDonald when all repeated case changes follow the same
 * capitalization rule. For irregular spelling, when two fragments
 * each switch case at least three times, one may consist entirely of familiar pairs.
 * Require two unseen pairs overall, including one in a word with multiple case changes.
 * Comparing three substantial fragments also protects an initial and a double surname.
 */
function irregularFragments(base: string, score: number): boolean {
  let fragments = 0;
  let sparse = 0;
  let irregular = 0;
  let alternating = 0;
  let unseen = 0;
  let compound = false;
  let irregularCase = false;
  for (const word of base.split(/[._-]+/)) {
    if (word.length < 4) {
      continue;
    }
    fragments++;
    const pairs = pairEvidence([word.toLowerCase()]);
    const changes = word.match(/(?<=[a-z])[A-Z]|(?<=[A-Z])[a-z]/g)?.length ?? 0;
    if (/^(?:[A-Z][a-z]+){2,}$/.test(word)) {
      compound = true;
    } else if (changes >= 2) {
      irregularCase = true;
    }
    if (changes >= 2 && pairs.unseen > 0) {
      irregular++;
    }
    if (changes >= 3) {
      alternating++;
    }
    unseen += pairs.unseen;
    if (!pairs.supported && (pairs.unseen > 0 || pairs.weight > 0)) {
      sparse++;
    }
  }
  if (compound && !irregularCase) {
    return false;
  }
  const mixedCase = alternating >= 2 && irregular > 0 && unseen >= 2;
  return fragments >= 3 && (irregular >= 2 || mixedCase || (sparse >= 2 && score >= 0));
}

/**
 * Test the original spelling against a compact stem after structured identifiers
 * have been removed. The final tie-breaker requires independently weak pair and
 * triple coverage. A strong transliteration or a trailing year raises the burden
 * of evidence to protect names missing from the small shared vocabulary.
 */
export function assessSpelling({
  base,
  stem,
  digits,
  distinct,
  changes,
  joined,
}: {
  base: string;
  stem: string;
  digits: number;
  distinct: number;
  changes: number;
  joined: boolean;
}): boolean {
  const length = stem.length;
  let score = transitionScore(stem);
  if (!digits && score > 0 && stem.includes("mc")) {
    score = Math.min(score, spellingScore(stem.replaceAll("mc", "mac")));
  }
  if (changes === 3 && digits >= 2 && joined && distinct >= 8 && 2 * score > -length) {
    return true;
  }
  if ((changes >= 4 && score > -length) || (changes >= 2 && score > 0)) {
    return true;
  }
  if (length < 10) {
    return false;
  }
  const year =
    digits === 4 && changes === 1 && /(?:19|20)[0-9]{2}$/.test(base.replace(/[._-]/g, ""));
  if (score > (year ? 2 : 1) * (length - 1)) {
    return true;
  }
  if (digits || length < 12 || distinct < 8) {
    return false;
  }
  if (!joined) {
    return irregularFragments(base, score);
  }
  const pairs = pairEvidence([stem]);
  const scarce = 2 * pairs.common < pairs.total;
  if (distinct >= 10 && 2 * score > length && !pairs.trigram && (length >= 14 || scarce)) {
    return true;
  }
  if (pairs.unseen < 2 || 5 * pairs.supported > length - 2) {
    return false;
  }
  const folded = /[crsd]z|[csktpgzw]h|qu/.test(stem);
  if (score >= 0) {
    return scarce || !folded;
  }
  /*
   * A mildly negative score needs evidence away from the join between names.
   * Preserve transliterations and Mc surnames even if the ending is unfamiliar.
   */
  if (2 * score <= -length || folded || stem.includes("mc")) {
    return false;
  }
  const last = (stem.charCodeAt(length - 2) - 97) * 26 + stem.charCodeAt(length - 1) - 97;
  return pairs.supported === 0 || pairsTable[last] === "0";
}
