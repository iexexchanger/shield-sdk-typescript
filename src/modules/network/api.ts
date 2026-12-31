import { networkDirectory } from "./directory.js";
import { networkFeatures, networkTransition } from "./references.js";
import { publicOrigin, isPublicHostname } from "./origin.js";
import { networkObservation, networkDiagnostics } from "./observations.js";

/**
 * Local network attribution for server-owned request metadata. Resolve the trusted
 * peer and configured proxy boundary before attaching evidence to an assessment.
 */
export function networkTools() {
  return Object.freeze({
    /**
     * Build a local longest-prefix lookup from a versioned set of CIDRs.
     * Supply the expiry in Unix seconds. A healthy lookup with no match
     * returns null, while an expired directory reports its stale state.
     */
    directory: networkDirectory,

    /**
     * Resolve a canonical client address by walking from the direct peer
     * through trusted proxies. Private or reserved addresses return null.
     * A trusted proxy with a malformed forwarding chain raises an error.
     */
    publicOrigin,

    /**
     * Classify a hostname for use in public network metadata. This lexical check
     * does not contact DNS or establish the identity of a remote machine.
     */
    isPublicHostname,

    /**
     * Derive project-specific address and prefix references. The default
     * prefix lengths are 24 bits for IPv4 and 64 bits for IPv6. Optional
     * country and ASN observations remain local to the derivation.
     */
    extract: networkFeatures,

    /**
     * Correlate references across two approved key versions during a rotation window.
     * Discard the former key once the transition completes.
     */
    transition: networkTransition,

    /**
     * Resolve the peer and optionally compare it with an independently
     * verified origin. A disagreement returns conflict without attaching
     * either identity. Missing peer data returns a diagnostic reason.
     */
    observe: networkObservation,

    /**
     * Summarize up to 10,000 observations in one window. check_gateway
     * flags unusually concentrated traffic for an operator to investigate,
     * since many legitimate visitors can share the same public address.
     */
    diagnose: networkDiagnostics,
  });
}
