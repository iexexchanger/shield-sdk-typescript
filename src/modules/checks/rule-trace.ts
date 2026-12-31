import { record, code } from "../../core/validation/values.js";
import { validDecision, validList } from "../../core/validation/vocabulary.js";

/**
 * Validate the pilot decision independently from the active one. Check each evidence list
 * before exposing the comparison to application code.
 */
export function validTrace(value: unknown): boolean {
  if (value === undefined) {
    return true;
  }
  if (
    !record(value) ||
    !code(value.determining) ||
    typeof value.group !== "string" ||
    !["pilot", "shadow", "control", "live"].includes(value.group)
  ) {
    return false;
  }
  return (
    validDecision(value.baseline) &&
    validDecision(value.candidate) &&
    validList(value.counted, code) &&
    validList(value.excluded, code) &&
    validList(
      value.entries,
      (item) =>
        record(item) &&
        code(item.signal) &&
        typeof item.status === "string" &&
        /^[a-z_]{1,64}$/.test(item.status),
    )
  );
}
