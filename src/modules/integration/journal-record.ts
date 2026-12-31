import { record, type JsonObject } from "../../core/validation/values.js";

/**
 * Decode a record supplied by the application's database adapter. Malformed
 * results must not expose snippets of journal data in JSON parse errors or
 * masquerade as the empty object used to represent an idle queue.
 */
export function journalRecord(raw: string): JsonObject {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new TypeError("invalid_journal_result");
  }
  if (!record(value)) {
    throw new TypeError("invalid_journal_result");
  }
  return value;
}
