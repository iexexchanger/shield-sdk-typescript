import { createHmac } from "node:crypto";
import { validID } from "../../core/validation/values.js";
import { masked } from "./address.js";
import { resolveOrigin } from "./origin.js";
import type { NetworkReferences, NetworkOptions } from "./types.js";

/**
 * Rotation requires both version and secret for each side. Never infer the old
 * version from a timestamp, since sites can migrate on independent schedules.
 */
interface RotationKey {
  version: string;
  secret: string;
}

/**
 * Derive network references locally. Key version, profile and purpose partition the values
 * so a reference cannot silently cross unrelated tracking contexts.
 */
export function networkFeatures(
  peer: string,
  forwardedFor: string | null,
  trustedProxies: readonly string[],
  secret: string,
  profile: string,
  options: NetworkOptions = {},
): NetworkReferences {
  const version = options.version ?? "1";
  if (
    typeof version !== "string" ||
    !/^[a-zA-Z0-9_-]{1,32}$/.test(version) ||
    !validID(profile) ||
    typeof secret !== "string" ||
    Buffer.byteLength(secret) < 32
  ) {
    throw new TypeError("invalid_network_context");
  }
  const address = resolveOrigin(peer, forwardedFor, trustedProxies);
  const bits = address.length === 4 ? (options.ipv4 ?? 24) : (options.ipv6 ?? 64);
  if (!Number.isInteger(bits) || bits < 1 || bits > address.length * 8) {
    throw new TypeError("invalid_network_prefix");
  }
  const scope = "shield-network-v1\0" + profile + "\0" + version + "\0";

  /**
   * Separate the purposes within each profile and key version. A full
   * address prefix and the corresponding host must remain distinct even
   * when their normalized address bytes are identical.
   */
  const ref = (kind: string, value: string) =>
    createHmac("sha256", secret)
      .update(scope + kind + "\0" + value)
      .digest("hex");
  const result: NetworkReferences = {
    ip_ref: ref("ip", address.toString("hex")),
    prefix_ref: ref("prefix", masked(address, bits).toString("hex") + "/" + bits),
  };
  if (options.asn !== undefined) {
    if (!Number.isInteger(options.asn) || options.asn < 1 || options.asn > 4294967295) {
      throw new TypeError("invalid_network_asn");
    }
    result.asn_ref = ref("asn", String(options.asn));
  }
  /*
   * Country codes stay on the server. Only a scoped country reference participates in the
   * external assessment.
   */
  if (options.country !== undefined) {
    if (typeof options.country !== "string" || !/^[A-Za-z]{2}$/.test(options.country)) {
      throw new TypeError("invalid_network_country");
    }
    result.country_ref = ref("country", options.country.toUpperCase());
  }
  return result;
}

/**
 * Compute a transition between key versions for the local rotation window. The outgoing
 * assessment should use only the current reference set.
 */
export function networkTransition(
  peer: string,
  forwardedFor: string | null,
  trustedProxies: readonly string[],
  profile: string,
  current: RotationKey,
  previous: RotationKey,
  options: NetworkOptions = {},
): { current: NetworkReferences; previous: NetworkReferences } {
  if (!current.version || !previous.version || current.version === previous.version) {
    throw new TypeError("invalid_network_rotation");
  }

  /**
   * Hold the peer, proxy list and prefix lengths constant across both
   * derivations. The key's declared version overrides any default in the
   * shared network options for this side of the rotation.
   */
  const refs = (key: RotationKey) =>
    networkFeatures(peer, forwardedFor, trustedProxies, key.secret, profile, {
      ...options,
      version: key.version,
    });
  return { current: refs(current), previous: refs(previous) };
}
