/**
 * Shape of an untrusted JSON object after excluding arrays and null. Individual
 * properties remain unknown until the endpoint-specific parser validates them.
 */
export type JsonObject = Record<string, unknown>;

/**
 * Parse an unambiguous calendar timestamp and reject normalized impossible dates. Protocol
 * comparisons must not depend on the host's local date parser.
 */
export function instant(input: unknown): number {
  if (typeof input !== "string") {
    return NaN;
  }
  const parts =
    /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,9})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(
      input,
    );
  if (!parts?.[1] || parts[1].startsWith("0000-")) {
    return NaN;
  }
  const day = new Date(parts[1] + "T00:00:00Z");
  if (!Number.isFinite(day.valueOf()) || day.toISOString().slice(0, 10) !== parts[1]) {
    return NaN;
  }
  return Date.parse(input);
}

/**
 * Check the canonical length and character set used by protocol identifiers. Invalid
 * values must never enter headers or resource bindings.
 */
export function validID(value: unknown): value is string {
  return typeof value === "string" && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value);
}

/**
 * Inspect control characters before accepting a textual field. Line breaks and invisible
 * delimiters can alter how a value is displayed downstream.
 */
export function hasControlCharacter(text: string): boolean {
  for (let offset = 0; offset < text.length; offset++) {
    const code = text.charCodeAt(offset);
    if (code < 32 || code === 127) {
      return true;
    }
  }
  return false;
}

/**
 * Use the same domain boundary for trusted site configuration and mailbox metadata.
 * Provider-specific interpretation and DNS checks belong to the service.
 */
export function validDomain(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !hasControlCharacter(value) &&
    !/[@/\s\uD800-\uDFFF]/u.test(value)
  );
}

/**
 * Validate text with the protocol's UTF-8 byte limit. JavaScript string length alone is
 * insufficient for non-ASCII messages and would diverge from PHP.
 */
export function validText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim() !== "" &&
    Buffer.byteLength(value) <= 2048 &&
    !hasControlCharacter(value) &&
    !/\p{Cs}/u.test(value)
  );
}

/**
 * Narrow a decoded JSON value to an object with named fields. Arrays
 * also have enumerable keys in JavaScript, so exclude them before a
 * feature checks the required properties of a command or receipt.
 */
export function record(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Resolve only recognized protocol error information. Arbitrary text from an intermediary
 * must stay out of application diagnostics.
 */
export function code(value: unknown): boolean {
  return typeof value === "string" && /^[A-Z0-9_]{1,64}$/.test(value);
}

/**
 * Narrow a field to an own property of a fixed protocol dictionary. Checking the
 * prototype chain would also accept built-in names such as constructor.
 */
export function knownKey<T extends object>(dictionary: T, key: unknown): key is keyof T {
  return typeof key === "string" && Object.hasOwn(dictionary, key);
}

/**
 * Narrow counters only after inspecting every required own field. The caller sets the
 * maximum for its operation and separately validates any nonnumeric metadata.
 */
export function validCounters<T extends string>(
  value: JsonObject,
  fields: readonly T[],
  maximum = Number.MAX_SAFE_INTEGER,
): value is Record<T, number> & JsonObject {
  return fields.every((field) => {
    const count = value[field];
    return (
      Object.hasOwn(value, field) &&
      typeof count === "number" &&
      Number.isSafeInteger(count) &&
      count >= 0 &&
      count <= maximum
    );
  });
}
