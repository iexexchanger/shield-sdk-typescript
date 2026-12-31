import { ShieldError } from "../../error.js";
import type { Pipeline } from "../../core/http/pipeline.js";
import { validSiteDiagnostics, type SiteDiagnostics } from "./snapshot.js";

import { connectionCheck } from "./connection-check.js";
import { siteEventScopes, siteSession } from "./site.js";

/**
 * Evaluate local site health and event routing before sending a diagnostic snapshot.
 * These methods examine the supplied evidence without contacting a remote service.
 */
export function diagnosticTools() {
  return Object.freeze({
    /**
     * Reconcile the route and mail counters of a closed window. Empty
     * windows, missing outcomes, stale snapshots and quarantined receipts
     * remain distinguishable in the returned status and issues.
     */
    inspect: connectionCheck,

    /**
     * Narrow an unknown input to the diagnostic contract before storing or publishing it.
     * Extra fields are rejected to keep private business records out of the aggregate.
     */
    valid: validSiteDiagnostics,

    /**
     * Return the grant names required for an event's declared source.
     * An empty result means the source and type cannot be routed together.
     * A local denial requires an additional grant.
     */
    scopes: siteEventScopes,

    /**
     * Derive a temporary reference from an approved nonce and site key.
     * Supply issuedAt and now in Unix seconds. An unapproved session or
     * one at least five minutes old produces null.
     */
    session: siteSession,
  });
}

/**
 * Publish only an aggregate window. Its serialized content determines the
 * replay key, so a changed measurement can never reuse the prior receipt.
 */
export function connectedDiagnostics(session: Pipeline) {
  return Object.freeze({
    ...diagnosticTools(),

    /**
     * Submit one validated aggregate after the interval closes. The
     * idempotency key is derived from the serialized snapshot. A repeated
     * delivery must preserve the document, including its field order.
     */
    publish(snapshot: SiteDiagnostics): Promise<void> {
      return session.execute({
        path: "diagnostics",

        /**
         * The snapshot already contains all permitted fields. Adding site
         * or language metadata would invalidate this aggregate schema.
         */
        payload: () => snapshot,
        validate: validSiteDiagnostics,

        /**
         * The publication endpoint returns a single affirmative flag.
         * Extra fields or a negative acknowledgment do not complete the upload.
         */
        decode(reply, _sent, language) {
          if (Object.keys(reply).length !== 1 || reply.accepted !== true) {
            throw new ShieldError("invalid_ack", 0, false, 0, language);
          }
        },
      });
    },
  });
}
