import { ReserveIntent, failureAction } from "./reserve-intent.js";
import type { ReserveTerms } from "./types.js";

/**
 * Manage a site's reservation lifecycle with its own transaction and signing secret.
 * Shield supplies the assessment while the site's database owns the actual hold.
 */
export function exchangeTools() {
  return Object.freeze({
    /**
     * Create the local intent for one immutable quote. This step derives
     * references only. Claim the intent before screening the order and
     * request a hold within the transaction that creates the order.
     */
    reserve(terms: ReserveTerms, secret: string): ReserveIntent {
      return new ReserveIntent(terms, secret);
    },

    /**
     * Release an existing hold inside the caller's transaction. Supply the same project
     * and order references originally used to claim that reservation.
     */
    release: ReserveIntent.release,

    /**
     * Choose wait or deny when no usable assessment was received. A defer
     * policy can wait for known temporary conditions. Unknown failures
     * always deny the reservation.
     */
    failureAction: failureAction,
  });
}
