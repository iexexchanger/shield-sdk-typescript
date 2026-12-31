import type { MailContext, MailNodePolicy, VersionedMail } from "./types.js";
import { ShieldError } from "../../error.js";
import type { Pipeline } from "../../core/http/pipeline.js";
import { prepareMail, sequentialMailSuffixes } from "./mail-profile.js";
import { activeMailPolicy, readMailPolicy } from "./mail-policy.js";
import { MailPermit } from "./mail-permit.js";
import { acceptPublicMail, mailReceipt } from "./public-mail.js";
import { deliveryBounce, deliveryReferences } from "./delivery.js";
import { validPolicyRead, validPolicyReceipt } from "./policy-input.js";
import { captureInput } from "../../core/protocol/input.js";
import { instant } from "../../core/validation/values.js";

/**
 * Prepare mailbox evidence and manage local delivery state. No method in this group
 * uses the API credential, and the application provides its own correlation secret.
 */
export function mailTools() {
  return Object.freeze({
    /**
     * Prepare a private recipient for a check. The result includes an ASCII
     * domain, an exact address reference and a versioned alias group. Use
     * a project-specific salt of at least 32 bytes. Set smtpUtf8 to false
     * when your sender cannot deliver to international local parts.
     */
    features(address: string, salt: string, smtpUtf8 = true): VersionedMail {
      return prepareMail(address, salt, smtpUtf8, (message) => new ShieldError(message));
    },

    /**
     * Look for four consecutive numeric suffixes on the same domain and
     * prefix. The caller selects the observation window. Duplicate suffixes
     * do not extend the sequence, and relay addresses are skipped.
     */
    sequentialSuffixes: sequentialMailSuffixes,

    /**
     * Create a message identity tied to the purpose, recipient and expiry.
     * Call offer or offerService within the transaction that queues the
     * message. Constructing the permit alone consumes no delivery budget.
     */
    permit(context: MailContext, secret: string): MailPermit {
      return new MailPermit(context, secret);
    },

    /**
     * Pause the relevant mail flow only after verifying a complaint and
     * matching it to the original dispatch. Pass the time of the complaint
     * so delayed feedback is attributed to the correct operation.
     */
    pauseAfterTrustedComplaint: MailPermit.pauseAfterTrustedComplaint,

    /**
     * Prepare private references and await the application's enqueue
     * callback without looking up an account. Callback errors propagate.
     * Handle them privately and return the same public receipt on failure
     * to avoid revealing whether an account exists.
     */
    accept: acceptPublicMail,

    /**
     * Build a neutral, localized acknowledgment for public mail forms.
     * Its accepted status deliberately reveals nothing about eligibility,
     * queue success or delivery to a mailbox.
     */
    receipt: mailReceipt,

    /**
     * Classify a verified enhanced SMTP status such as 5.1.1 for a bounce
     * event. Keep provider diagnostic text and the raw recipient out of
     * the event payload.
     */
    bounce: deliveryBounce,

    /**
     * Derive sender_ref and template_ref for an email.sent event from the
     * project's sender and template identifiers. The application selects
     * the delivery route and keeps the original identifiers locally.
     */
    deliveryReferences,

    /**
     * Return true only for a recognized domain under an enabled, unexpired
     * policy whose provider is outside the pause list. Evaluate the cached
     * policy at dispatch time and keep local sending limits in force.
     */
    isPolicyActive: activeMailPolicy,
  });
}

/**
 * Combine local mailbox tools with the two operations available to an
 * authenticated sender. The service must confirm the exact node and revision.
 */
export function connectedMail(session: Pipeline) {
  const { execute, project, language } = session;
  return Object.freeze({
    ...mailTools(),

    /**
     * Fetch a fresh policy for a specific worker. The result is frozen,
     * including its sorted provider list. Reject a different node or an
     * expired revision before updating the worker's cache.
     */
    policy(nodeRef: string, key: string): Promise<MailNodePolicy> {
      return execute({
        path: "mail/policy",
        key,

        /**
         * The site's domain identifies a domain-bound credential. The
         * node reference chooses the worker that will enforce the policy.
         */
        payload: () => ({ node_ref: nodeRef, domain: project.domain }),
        validate: validPolicyRead,

        /**
         * Read the node from the validated request so that a concurrent
         * configuration refresh cannot reassign a policy to another worker.
         */
        decode(reply, sent) {
          if (typeof sent.node_ref !== "string") {
            throw new ShieldError("invalid_payload", 0, false, 0, language);
          }
          return readMailPolicy(sent.node_ref, reply, language);
        },
      });
    },

    /**
     * Confirm the exact revision after the worker stores it durably.
     * A refresh during delivery cannot substitute a different revision.
     * Expired policies fail locally before a request is made.
     */
    async acknowledge(policy: MailNodePolicy, key: string): Promise<void> {
      const { node_ref, version, expires_at } = captureInput(language, () => ({
        node_ref: policy.node_ref,
        version: policy.version,
        expires_at: policy.expires_at,
      }));
      if (!(instant(expires_at) > Date.now())) {
        throw new ShieldError("expired", 0, false, 0, language);
      }
      return execute({
        path: "mail/policy/ack",
        key,

        /**
         * Only the node and revision identify the stored policy. The
         * worker never sends its copy of the provider list back as input.
         */
        payload: () => ({ node_ref, version, domain: project.domain }),
        validate: validPolicyReceipt,

        /**
         * Only a positive receipt for this node and exact revision may
         * advance the local record of acknowledged policy updates.
         */
        decode(reply, sent) {
          if (
            Object.keys(reply).length !== 3 ||
            reply.node_ref !== sent.node_ref ||
            reply.version !== sent.version ||
            reply.acknowledged !== true
          ) {
            throw new ShieldError("invalid_ack", 0, false, 0, language);
          }
        },
      });
    },
  });
}
