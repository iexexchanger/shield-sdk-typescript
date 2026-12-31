/**
 * All supported notifications originate from one project. Check that project against
 * application-owned settings before relying on the event's specific fields.
 */
interface WebhookBase {
  schema: 2;
  project_id: number;
}

/**
 * One-time subscription challenge for a verified project. After accepting
 * the authenticated event, pass this exact challenge to confirmation to
 * build the response for the requesting subscription.
 */
export interface SubscriptionChallenge extends WebhookBase {
  type: "subscription.verify";
  challenge: string;
}

/**
 * Usage observed when a project crossed a percentage threshold for the
 * specified billing month. Units and quota describe that instant. Consult
 * the current usage report before applying a lasting capacity change.
 */
export interface QuotaNotification extends WebhookBase {
  type: "quota.threshold";
  month: string;
  threshold: number;
  units: number;
  monthly_quota: number;
}

/**
 * Authenticated subscription challenges and quota notifications. Dispatch on the event
 * type before accessing the fields of a specific variant.
 */
export type WebhookEvent = SubscriptionChallenge | QuotaNotification;

/**
 * Supply the original request bytes and one value for each signed header.
 * The timestamp is the original Unix-second string. Resolve the expected
 * numeric project ID and hexadecimal signing secret from trusted local
 * settings before handing the envelope to receive.
 */
export interface WebhookEnvelope {
  secret: string;
  project: number;
  eventId: string;
  timestamp: string;
  signature: string;
  body: Uint8Array;
}
