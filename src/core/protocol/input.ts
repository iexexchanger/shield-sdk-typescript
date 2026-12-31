import { ShieldError } from "../../error.js";
import type { Language } from "./context.js";
import { record, type JsonObject } from "../validation/values.js";

/**
 * The gateway measures UTF-8 bytes after JSON escaping. Apply this ceiling to
 * local journal entries as well as submissions, including report queries.
 */
export const requestLimit = 64 * 1024;

/**
 * Run code that reads application-owned data without letting getter, proxy or JSON
 * conversion errors escape into logs. Only use this at payload boundaries, before
 * starting an operation or interpreting a remote outcome.
 */
export function captureInput<T>(language: Language, read: () => T): T {
  try {
    return read();
  } catch {
    throw new ShieldError("invalid_payload", 0, false, 0, language);
  }
}

/**
 * Capture exactly the fields a JSON receiver can observe. Validate after
 * encoding so nested getters, undefined values and custom serializers cannot
 * introduce unchecked fields into the request or change receipt ownership.
 */
export function encodeDocument(
  input: unknown,
  accepts: (fields: JsonObject) => boolean,
  limit = requestLimit,
) {
  if (!record(input)) {
    throw new TypeError("invalid_document");
  }
  const body = JSON.stringify({ ...input, toJSON: undefined });
  if (Buffer.byteLength(body) > limit) {
    throw new TypeError("document_too_large");
  }
  const fields: unknown = JSON.parse(body);
  if (!record(fields) || !accepts(fields)) {
    throw new TypeError("invalid_document");
  }
  return { body, fields };
}

/**
 * Reuse the same encoding rules before storing a local operation. A malformed
 * restored object is simply ineligible, including when its serializer throws.
 */
export function acceptsDocument(
  input: unknown,
  validate: (fields: JsonObject) => boolean,
): boolean {
  try {
    encodeDocument(input, validate);
    return true;
  } catch {
    return false;
  }
}
