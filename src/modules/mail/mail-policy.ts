import { instant } from "../../core/validation/values.js";
import { ShieldError } from "../../error.js";
import { mailProviders } from "./generated/mail-providers.js";
import type { Language } from "../../core/protocol/context.js";

import { type MailNodePolicy } from "./types.js";
export type { MailNodePolicy } from "./types.js";

/**
 * Look up the recipient domain in the generated provider registry.
 * An unknown domain, a paused provider, a disabled policy or an expired
 * snapshot all return false. The caller selects the correct worker's
 * snapshot before invoking this local check.
 */
export function activeMailPolicy(policy: MailNodePolicy, domain: string): boolean {
  /*
   * Only own properties were generated from the provider registry. JavaScript object
   * members must never activate the policy for an unrecognized domain.
   */
  const normalized = domain.toLowerCase();
  if (!Object.hasOwn(mailProviders, normalized)) return false;
  const provider = mailProviders[normalized];
  return (
    policy.enabled &&
    instant(policy.expires_at) > Date.now() &&
    !!provider &&
    !policy.paused_providers.includes(provider.id)
  );
}

/**
 * Verify the requested node, positive revision and expiry before caching
 * the reply. Check the syntax and uniqueness of provider identifiers and
 * freeze a sorted copy so a caller cannot change the pause list in place.
 */
export function readMailPolicy(
  node: string,
  body: Record<string, unknown>,
  language?: Language,
): MailNodePolicy {
  const providers = body.paused_providers;
  if (
    Object.keys(body).length !== 5 ||
    body.node_ref !== node ||
    typeof body.version !== "number" ||
    !Number.isSafeInteger(body.version) ||
    body.version < 1 ||
    typeof body.enabled !== "boolean" ||
    typeof body.expires_at !== "string" ||
    !Number.isFinite(instant(body.expires_at)) ||
    !Array.isArray(providers) ||
    providers.length > 256 ||
    !providers.every((id) => typeof id === "string" && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id)) ||
    new Set(providers).size !== providers.length
  ) {
    throw new ShieldError("invalid_response", 0, false, 0, language);
  }
  if (instant(body.expires_at) <= Date.now())
    throw new ShieldError("expired", 0, false, 0, language);
  return Object.freeze({
    node_ref: node,
    version: body.version,
    expires_at: body.expires_at,
    enabled: body.enabled,
    paused_providers: Object.freeze([...providers].sort()),
  });
}
