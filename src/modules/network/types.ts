/**
 * Network evidence attached to an assessment. Supply a raw client IP or a
 * private IP reference. A previous reference is valid only during rotation
 * with a different current reference. Category, Tor or country evidence
 * requires a local source and the original observation timestamp.
 */
export interface Network {
  ip?: string;
  ip_ref?: string;
  previous_ip_ref?: string;
  prefix_ref?: string;
  asn_ref?: string;
  country_ref?: string;
  source_version?: string;
  category?:
    | "datacenter"
    | "mobile"
    | "shared"
    | "residential"
    | "hosting"
    | "proxy"
    | "vpn"
    | "corporate"
    | "unknown";
  tor?: "detected" | "not_detected" | "unknown";
  source?: "local";
  observed_at?: string;
}

/**
 * Inputs to network.extract. ipv4 and ipv6 are prefix lengths in bits.
 * The version identifies the site's current derivation key. Populate ASN
 * and two-letter country code only from trusted network observations.
 */
export interface NetworkOptions {
  ipv4?: number;
  ipv6?: number;
  version?: string;
  asn?: number;
  country?: string;
}

/**
 * Project-specific pseudonyms for measured network characteristics. These references
 * support correlation without storing a raw client IP in the assessment.
 */
export interface NetworkReferences {
  ip_ref: string;
  prefix_ref: string;
  asn_ref?: string;
  country_ref?: string;
}

/**
 * Result of reconciling independent network observations. Unavailable or conflicting
 * sources cannot establish a trusted client address.
 */
export type NetworkObservation =
  | { status: "known"; network: NetworkReferences }
  | { status: "missing"; reason: "no_peer" | "invalid_forwarded_chain" | "invalid_network_address" }
  | { status: "conflict"; reason: "origin_disagreement" };

/**
 * Category measured by a current local network directory. Missing and stale records remain
 * separate diagnostic states rather than measured categories.
 */
export type NetworkCategory = Exclude<Network["category"], undefined | "unknown">;

/**
 * Synchronous directory lookup for a resolved public IP. Return null for
 * an absent prefix or an expired marker when the snapshot has lapsed.
 * A measured category needs a directory version and observed_at in Unix
 * seconds so the registration adapter can enforce freshness.
 */
export type LocalNetworkReader = (
  ip: string,
) => { category: NetworkCategory; version: string; observed_at: number } | { expired: true } | null;
