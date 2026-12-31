import { createHmac } from "node:crypto";
import type { EventSource } from "../events/types.js";

/**
 * Source-to-scope mapping for selecting a preconfigured transport. The server still
 * verifies the permissions attached to its actual API key.
 */
const allowed = new Map<EventSource, ReadonlySet<string>>([
  ["delivery", new Set(["email.delivered", "email.bounced", "email.complaint"])],
  ["payment", new Set(["exchange.paid", "exchange.completed", "exchange.cancelled"])],
  ["operator", new Set(["account.abuse", "account.reversed", "decision.applied", "local.denied"])],
  [
    "backend",
    new Set([
      "account.created",
      "account.activated",
      "account.useful",
      "privilege.granted",
      "exchange.created",
      "exchange.expired",
      "reserve.held",
      "reserve.released",
      "email.sent",
      "email.verified",
      "integration.window",
      "decision.applied",
      "local.denied",
    ]),
  ],
]);

/**
 * Resolve the grant for the recorded event source. Local denials also
 * require the local.denied grant. Return an empty list for incompatible
 * types or schemas so the caller cannot select a default credential.
 */
export function siteEventScopes(event: {
  schema_version?: number;
  event_source?: EventSource;
  type: string;
}): string[] {
  const source = event.event_source;
  if (event.schema_version !== 1 || !source || !allowed.get(source)?.has(event.type)) {
    return [];
  }
  const scopes = ["events." + source];
  if (event.type === "local.denied") {
    scopes.push("local.denied");
  }
  return scopes;
}

/**
 * Correlate events within a short-lived server session. Use a project-specific secret and
 * avoid passing a reusable account or browser identifier.
 */
export function siteSession(
  approved: boolean,
  key: string | Uint8Array,
  site: string,
  nonce: string,
  issuedAt: number,
  now: number,
): string | null {
  if (
    approved !== true ||
    Buffer.byteLength(key) < 32 ||
    !Number.isSafeInteger(issuedAt) ||
    !Number.isSafeInteger(now) ||
    issuedAt < 1 ||
    issuedAt > now ||
    now - issuedAt >= 300 ||
    typeof site !== "string" ||
    typeof nonce !== "string" ||
    !/^[A-Za-z0-9_-]{1,80}$/.test(site) ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(nonce)
  ) {
    return null;
  }
  return createHmac("sha256", key)
    .update(["session-v1", site, nonce, String(issuedAt)].join("\0"))
    .digest("hex");
}
