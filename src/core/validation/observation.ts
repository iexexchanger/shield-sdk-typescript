/**
 * The same statuses describe individual policy checks and mail evidence.
 * Keep the runtime vocabulary and public string literals synchronized.
 */
const statuses = [
  "passed",
  "matched",
  "disabled",
  "missing",
  "unavailable",
  "excepted",
  "not_applicable",
] as const;

/**
 * Outcome of an individual measurement. An observation can be missing,
 * disabled or inapplicable without implying a positive or negative match.
 */
export type CheckStatus = (typeof statuses)[number];

/**
 * Admit only statuses defined by the response contract. The predicate
 * narrows untrusted values before an observation becomes part of a result.
 */
export function validStatus(status: unknown): status is CheckStatus {
  return statuses.some((candidate) => status === candidate);
}
