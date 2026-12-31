/**
 * Bound ordinary response bytes separately from the larger export envelope. Keep the upper
 * limit independent of any size asserted by an intermediary.
 */
const responseLimit = 1024 * 1024;

/**
 * Require the contract version and compatible content metadata on success. Fetch decodes
 * compressed bodies, so their observed length cannot be compared to the compressed wire
 * size.
 */
export function validEnvelope(response: Response, raw: string): boolean {
  const version = response.headers.get("X-Shield-Contract");
  if (version !== "2.0") {
    return false;
  }
  const type = response.headers.get("Content-Type");
  if (type !== null && type.split(";", 1)[0]?.trim().toLowerCase() !== "application/json") {
    return false;
  }
  const length = response.headers.get("Content-Length");
  if (length === null) {
    return true;
  }
  if (!/^\d+$/.test(length)) {
    return false;
  }
  const encoding = response.headers.get("Content-Encoding")?.toLowerCase();
  if (encoding && encoding !== "identity") {
    return true;
  }
  return Number(length) === Buffer.byteLength(raw);
}

/**
 * Detect reflected connection material before exposing response data outside the
 * transport. A proxy can inadvertently include the original path or credential in its
 * reply.
 */
export function reflectsCredentials(value: unknown, key: string, route?: string): boolean {
  if (typeof value === "string") {
    return value.includes(key) || (route !== undefined && value.includes(route));
  }
  if (!value || typeof value !== "object") {
    return false;
  }
  for (const [name, item] of Object.entries(value)) {
    if (reflectsCredentials(name, key, route) || reflectsCredentials(item, key, route)) {
      return true;
    }
  }
  return false;
}

/**
 * Bound the response stream even after headers arrive. Cancel stalled readers explicitly
 * when a fetch wrapper does not propagate the signal, and discard any partial document.
 */
export async function readBounded(
  response: Response,
  signal: AbortSignal,
  reports = false,
): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) {
    return null;
  }
  const decoder = new TextDecoder("utf-8", { fatal: true });

  /**
   * Release a stalled or oversized body without waiting for the remote
   * peer. A cancellation error must not replace the original timeout or
   * turn a rejected response into a retryable transport failure.
   */
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  let length = 0;
  let text = "";
  try {
    if (signal.aborted) {
      cancel();
      signal.throwIfAborted();
    }
    while (true) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        try {
          return text + decoder.decode();
        } catch {
          return null;
        }
      }
      length += value.byteLength;
      if (length > (reports ? 12 * responseLimit : responseLimit)) {
        break;
      }
      try {
        text += decoder.decode(value, { stream: true });
      } catch {
        break;
      }
    }
    cancel();
    return null;
  } finally {
    signal.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

/**
 * Apply known Shield rate-limit pauses even when an intermediary drops Retry-After. An
 * unknown reason cannot grant automatic retry permission.
 */
export function rateLimitDelay(code: unknown, hint: string | null): number | null {
  if (code !== undefined && code !== "rate_limited" && code !== "capacity_exceeded") {
    return null;
  }
  if (hint) {
    return parseRetryAfter(hint);
  }
  if (code === "rate_limited") {
    return 60_000;
  }
  if (code === "capacity_exceeded") {
    return 1_000;
  }
  return null;
}

/**
 * Read a delay in seconds or a canonical HTTP date and return milliseconds.
 * A missing header permits the normal retry schedule. A malformed header
 * returns the maximum supported delay so an ambiguous instruction cannot
 * trigger an immediate automatic retry.
 */
export function parseRetryAfter(header: string | null): number {
  if (header === null) {
    return 0;
  }
  if (/^\d+$/.test(header)) {
    return Math.min(2147483, Number(header)) * 1000;
  }
  const time = new Date(header);
  if (!Number.isFinite(time.valueOf()) || time.toUTCString() !== header) {
    return 2147483000;
  }
  return Math.min(2147483000, Math.max(0, time.valueOf() - Date.now()));
}
