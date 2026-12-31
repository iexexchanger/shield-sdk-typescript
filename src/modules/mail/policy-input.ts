import { type JsonObject, validDomain } from "../../core/validation/values.js";
import { integer, matches } from "../../core/validation/schema.js";

/**
 * Worker identifiers have a narrower length limit than business identifiers.
 * Keep this rule common to reads and version acknowledgments.
 */
function nodeReference(value: unknown): boolean {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(value);
}

/**
 * A worker identifies itself and optionally its site. A business policy
 * version or a language field is outside this endpoint's request schema.
 */
const fields = { node_ref: nodeReference, domain: validDomain };

/**
 * Require a node when reading the current sender policy. Missing values
 * cannot silently select a default worker.
 */
export function validPolicyRead(value: JsonObject): boolean {
  return matches(value, fields) && "node_ref" in value;
}

/**
 * Bind the acknowledgment to a positive revision of this exact node.
 * Both identifiers must survive JSON serialization.
 */
export function validPolicyReceipt(value: JsonObject): boolean {
  return (
    matches(value, { ...fields, version: integer(1) }) && "node_ref" in value && "version" in value
  );
}
