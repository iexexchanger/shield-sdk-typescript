import { receiveWebhook, confirmWebhook } from "./webhook.js";
import { deliveryMessageDigest, verifyDeliveryWebhook } from "./delivery-webhook.js";

/**
 * Authenticate incoming Shield and delivery notifications independently from API
 * access. Use the original request bytes and the secret provisioned for that source.
 */
export function webhooksTools() {
  return Object.freeze({
    /**
     * Verify the project and signature over the original body bytes.
     * The storage callback must atomically record the event and its ID.
     * Return false for a duplicate to receive null, and throw on storage
     * failure so the caller can request redelivery.
     */
    receive: receiveWebhook,

    /**
     * Build the acknowledgment for a verified subscription.verify event.
     * Pass the challenge returned by receive. This method validates its
     * shape but cannot authenticate an arbitrary request body.
     */
    confirmation: confirmWebhook,

    /**
     * Verify a provider notification and derive the message digest and
     * event reference. Match the digest to a local dispatch and deduplicate
     * the event reference before applying delivery or complaint state.
     */
    verifyDelivery: verifyDeliveryWebhook,

    /**
     * Compute the digest for a provider's original message ID when storing
     * a dispatch. Supply the same installation, provider and signing secret
     * to verifyDelivery so the returned message_digest can be matched.
     */
    messageDigest: deliveryMessageDigest,
  });
}
