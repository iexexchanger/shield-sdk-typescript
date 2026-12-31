import { ShieldError } from "../../error.js";
import { endpoints } from "../protocol/endpoints.js";
import { uniqueFields } from "../protocol/json.js";
import { record, validText } from "../validation/values.js";
import type { Request } from "../protocol/operation.js";
import type { Credentials } from "../configuration/settings.js";
import type { WireReply } from "./transport.js";
import { parseRetryAfter, rateLimitDelay, reflectsCredentials, validEnvelope } from "./response.js";

/**
 * Freeze every object and array in a command response before exposing it
 * to a feature decoder. The transport owns this tree because it was parsed
 * from the received JSON. It cannot contain cycles or references to the
 * application's request, and the envelope check has bounded its depth.
 *
 * Traverse extension fields too. A shallow freeze would still let a second
 * consumer overwrite check details or remove a reason from a shared report.
 */
function freezeReceipt(value: unknown): void {
  if (value === null || typeof value !== "object") {
    return;
  }
  const children: readonly unknown[] = Object.values(value);
  for (const child of children) {
    freezeReceipt(child);
  }
  Object.freeze(value);
}

/**
 * Interpret the bounded wire document after the network attempt has ended.
 * Keep protocol errors separate from transport failures so an invalid receipt
 * cannot trigger a second submission through the network retry path.
 */
export function decodeEnvelope(
  credentials: Credentials,
  { path, language }: Request,
  { response, raw }: WireReply,
): Record<string, unknown> {
  const expected = endpoints[path].status;
  /*
   * An unconfirmed success needs reconciliation under the original key. HTTP 200 cannot
   * stand in for the HTTP 202 acknowledgment required by an event.
   */
  if (
    response.ok &&
    (response.status !== expected || raw === null || !validEnvelope(response, raw))
  ) {
    throw new ShieldError("invalid_response", 0, false, 0, language);
  }
  if (raw === null && !response.body && response.status >= 500) {
    /*
     * An empty gateway response differs from invalid UTF-8 or an oversized body. Honor its
     * backoff instructions when deciding whether another attempt is eligible.
     */
    throw new ShieldError(
      "request_failed",
      response.status,
      true,
      parseRetryAfter(response.headers.get("Retry-After")),
      language,
    );
  }
  if (raw === null) {
    throw new ShieldError("invalid_response", response.status, false, 0, language);
  }
  let result: unknown;
  try {
    result = JSON.parse(raw);
  } catch {
    /*
     * A temporary CDN failure can return HTML in place of JSON. The server's wait interval
     * still takes precedence over any automatic retry.
     */
    throw new ShieldError(
      "invalid_response",
      response.ok ? 0 : response.status,
      response.status >= 500,
      parseRetryAfter(response.headers.get("Retry-After")),
      language,
    );
  }
  if (!record(result) || !uniqueFields(raw)) {
    throw new ShieldError(
      "invalid_response",
      response.ok ? 0 : response.status,
      false,
      0,
      language,
    );
  }
  if (response.status !== expected) {
    const { status } = response;
    const code = result.code;
    if (
      (result.status !== undefined && result.status !== status) ||
      (code !== undefined && typeof code !== "string") ||
      (code === "quota_exhausted" && (status !== 429 || result.retryable !== false)) ||
      (result.retryable !== undefined && typeof result.retryable !== "boolean")
    ) {
      throw new ShieldError("invalid_response", response.status, false, 0, language);
    }
    const hint = response.headers.get("Retry-After");
    const delay = status === 429 ? rateLimitDelay(code, hint) : parseRetryAfter(hint);
    const retryable =
      status === 429
        ? delay !== null && result.retryable === true
        : status >= 500 && result.retryable !== false;
    throw new ShieldError("request_failed", status, retryable, delay ?? 0, language, code);
  }
  const route = credentials.baseUrl.split("/s/")[1];
  if (reflectsCredentials(result, credentials.apiKey, route)) {
    throw new ShieldError("invalid_response", 0, false, 0, language);
  }

  if (endpoints[path].family === "command") {
    if (result.language !== language || !validText(result.message)) {
      throw new ShieldError("invalid_response", 0, false, 0, language);
    }
    freezeReceipt(result);
  }
  return result;
}
