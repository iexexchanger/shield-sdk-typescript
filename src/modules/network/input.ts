import { isIP } from "node:net";
import { validID } from "../../core/validation/values.js";
import { choice, fingerprint, matches, timestamp } from "../../core/validation/schema.js";

/**
 * The API accepts one unqualified IP literal. Zone names identify interfaces
 * on the local machine and cannot represent the remote visitor.
 */
export function addressLiteral(value: unknown): value is string {
  return typeof value === "string" && !value.includes("%") && isIP(value) !== 0;
}

/**
 * A provider observation must carry a source and observation time. A
 * network reference by itself does not assert a country or classification.
 */
const networkFields = {
  ip: addressLiteral,
  ip_ref: fingerprint,
  previous_ip_ref: fingerprint,
  prefix_ref: fingerprint,
  asn_ref: fingerprint,
  country_ref: fingerprint,
  source: choice("local"),
  source_version: validID,
  observed_at: timestamp,
  tor: choice("detected", "not_detected", "unknown"),
  category: choice(
    "vpn",
    "proxy",
    "hosting",
    "shared",
    "mobile",
    "corporate",
    "residential",
    "unknown",
    "datacenter",
  ),
};

/**
 * Reject mixed representations and incomplete key rotations even for
 * records restored directly from an application journal.
 */
export function validNetwork(value: unknown): boolean {
  if (!matches(value, networkFields)) {
    return false;
  }
  if ("ip" in value && "ip_ref" in value) {
    return false;
  }
  if ("previous_ip_ref" in value && (!value.ip_ref || value.previous_ip_ref === value.ip_ref)) {
    return false;
  }
  const observed = "category" in value || "tor" in value || "country_ref" in value;
  if (observed) {
    return value.source === "local" && "observed_at" in value;
  }
  return !("source" in value || "observed_at" in value || "source_version" in value);
}
