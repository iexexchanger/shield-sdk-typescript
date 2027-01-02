import { record, knownKey, instant, type JsonObject } from "./values.js";

/**
 * Each supplied field must pass its declared check. Required fields and
 * relationships between fields belong to the feature that knows their meaning.
 */
export type FieldRules = Readonly<Record<string, (value: unknown) => boolean>>;

/**
 * Reject undeclared properties before reading a rule. Prototype names and
 * arbitrary visitor form data are never part of a request schema.
 */
export function matches(value: unknown, rules: FieldRules): value is JsonObject {
  if (!record(value)) {
    return false;
  }
  for (const [key, field] of Object.entries(value)) {
    const check = knownKey(rules, key) ? rules[key] : undefined;
    if (!check || !check(field)) {
      return false;
    }
  }
  return true;
}

/**
 * Build a predicate for one closed string vocabulary. A successful match
 * narrows the field to the actual permitted literals so the consumer can
 * dispatch on its value without converting or normalizing the input.
 */
export function choice<const T extends string>(...allowed: readonly T[]) {
  return (value: unknown): value is T => allowed.some((option) => option === value);
}

/**
 * Build an inclusive integer range check for a wire field. Revisions and
 * counters use different minimums. Every range also requires a safe integer
 * so adjacent values cannot silently collapse to the same number.
 */
export function integer(minimum = 0, maximum = Number.MAX_SAFE_INTEGER) {
  return (value: unknown): value is number =>
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= minimum &&
    value <= maximum;
}

/**
 * Check the 64 lowercase hexadecimal characters used for network and
 * account references, confirmation proofs and file digests. This validates
 * the representation only. Each feature verifies ownership separately.
 */
export function fingerprint(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

/**
 * Preserve the difference between an omitted measurement, false and zero.
 * Only a literal JSON boolean represents a supplied flag.
 */
export function flag(value: unknown): value is boolean {
  return typeof value === "boolean";
}

/**
 * Reject ambiguous dates before comparing a measurement with the eventual
 * assessment or using a timestamp as part of a persisted document.
 */
export function timestamp(value: unknown): value is string {
  return Number.isFinite(instant(value));
}
