import { fingerprint } from "../../core/validation/schema.js";
import { networkFeatures } from "./references.js";
import type { NetworkObservation, NetworkOptions } from "./types.js";

/**
 * The direct peer is required. When a second trusted origin is available,
 * compare the two normalized address references and withhold the result
 * on disagreement. Without that second observation, a valid primary peer
 * still supplies a known network.
 */
export function networkObservation(
  peer: string | null,
  forwardedFor: string | null,
  trustedProxies: readonly string[],
  secret: string,
  profile: string,
  options: NetworkOptions = {},
  verifiedOrigin: string | null = null,
): NetworkObservation {
  if (!peer) {
    return { status: "missing", reason: "no_peer" };
  }
  try {
    const network = networkFeatures(peer, forwardedFor, trustedProxies, secret, profile, options);
    if (
      verifiedOrigin !== null &&
      network.ip_ref !== networkFeatures(verifiedOrigin, null, [], secret, profile, options).ip_ref
    ) {
      return { status: "conflict", reason: "origin_disagreement" };
    }
    return { status: "known", network };
  } catch (error) {
    /*
     * Invalid network settings are an integration error. Do not hide a broken configuration by
     * reporting the observation as merely unavailable.
     */
    if (
      error instanceof TypeError &&
      (error.message === "invalid_forwarded_chain" || error.message === "invalid_network_address")
    ) {
      return { status: "missing", reason: error.message };
    }
    throw error;
  }
}

/**
 * Count known, missing and conflicting observations separately. Suggest
 * checking the gateway when at least 20 known observations are available
 * and one address accounts for 90 percent or more. Shared networks can
 * produce this pattern even in the absence of abuse.
 */
export function networkDiagnostics(observations: Iterable<NetworkObservation>) {
  const counters = { known: 0, missing: 0, conflict: 0, largest_group: 0 };
  const groups = new Map<string, number>();
  let seen = 0;
  for (const row of observations) {
    seen += 1;
    if (seen > 10000) {
      throw new RangeError("network_window_too_large");
    }
    if (row.status === "missing" || row.status === "conflict") {
      counters[row.status] += 1;
      continue;
    }
    const ref = row.network?.ip_ref;
    if (row.status !== "known" || !fingerprint(ref)) {
      throw new TypeError("invalid_network_observation");
    }
    counters.known += 1;
    const count = (groups.get(ref) ?? 0) + 1;
    groups.set(ref, count);
    counters.largest_group = Math.max(counters.largest_group, count);
  }
  return {
    ...counters,
    check_gateway: counters.known >= 20 && counters.largest_group * 10 >= counters.known * 9,
  };
}
