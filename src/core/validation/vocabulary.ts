import type { Action, Confidence, Decision } from "../protocol/context.js";

/**
 * Inspect every position in a protocol list. Array.every silently skips missing slots in
 * locally constructed JavaScript arrays, while JSON encodes the same slots as null.
 * Checking ownership keeps both paths consistent without serializing private data again.
 */
export function validList(value: unknown, accepts: (entry: unknown) => boolean): boolean {
  if (!Array.isArray(value)) {
    return false;
  }
  for (let index = 0; index < value.length; index++) {
    if (!Object.hasOwn(value, index) || !accepts(value[index])) {
      return false;
    }
  }
  return true;
}

/**
 * The same decision vocabulary applies to active responses, shadow comparisons and model
 * evidence. An automatic protection proposal has a narrower set of allowed actions.
 */
export function validDecision(value: unknown): value is Decision {
  return (
    value === "allow" ||
    value === "limit" ||
    value === "block" ||
    value === "review" ||
    value === "verify_email"
  );
}

/**
 * Validate a declared confidence level without interpreting an omitted measurement as
 * low confidence. Optional evidence must check presence before using this predicate.
 */
export function validConfidence(value: unknown): value is Confidence {
  return value === "low" || value === "medium" || value === "high";
}

/**
 * Keep live decisions and their historical detail records on the same action vocabulary.
 * An application route or a later event name cannot stand in for the original action.
 */
export function validAction(value: unknown): value is Action {
  return value === "auth.register" || value === "exchange.create" || value === "email.send";
}
