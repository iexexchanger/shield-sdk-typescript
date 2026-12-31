import type { familyVersion } from "./generated/mail-providers.js";

/**
 * The recipient reference identifies the exact spelling within this project.
 * Keep the domain separate so a registration check needs no clear-text
 * recipient when the client has opted into local feature extraction.
 */
type Basic = {
  domain: string;
  address_ref: string;
  generated_name_signal: "high" | "low" | "unknown";
};

/**
 * Output of mail.features. address_ref identifies a specific recipient.
 * family_v2_ref groups supported aliases according to the provider rules.
 * Persist the grouping version with its reference. Never use the grouping
 * reference as a delivery address or proof of ownership.
 */
export type VersionedMail = Basic & {
  name_pattern?: string;
  family_version: typeof familyVersion;
  family_v2_ref: string;
};

/**
 * A series snapshot describes evidence at request time. The effective action still comes
 * from the decision and the mode selected for the operation.
 */
export const reasons = {
  quiet: "NO_SERIES",
  missing: "MAIL_DOMAIN_MISSING",
  partial: "MAIL_SERIES_PARTIAL",
  observed: "MAIL_DOMAIN_ROTATION",
  linked: "MAIL_SERIES_LINKED",
  confirmed: "MAIL_SERIES_CONFIRMED",
} as const;

/**
 * These counts describe the same observation window. The decoder checks
 * each value and its relationship to the others before displaying a series.
 */
export const counters = [
  "attempts",
  "hosts",
  "single_hosts",
  "mailboxes",
  "networks",
  "created",
  "abuse",
  "good",
  "groups",
] as const;

/**
 * Observed signup activity across mail hosts during the stated interval.
 * The scope may span a domain, branch, zone or infrastructure provider.
 * A proposed intervention needs confirmation in the assessment decision.
 */
export interface MailSeries extends Readonly<Record<(typeof counters)[number], number>> {
  /**
   * Revision of the series summary. The interpretation of counters
   * and window lengths belongs to this specific schema.
   */
  readonly version: 1;

  /**
   * Opaque identifier for an observed group of hosts. The service
   * omits it when no groups could be established.
   */
  readonly id?: string;

  /**
   * Observed degree of linkage. Confirmation requires independent
   * evidence beyond the appearance of a domain series.
   */
  readonly status: keyof typeof reasons;

  /**
   * Technical explanation associated with this series state.
   * The SDK verifies the reason against the reported status.
   */
  readonly reason: (typeof reasons)[keyof typeof reasons];

  /**
   * Level at which the service grouped mail hosts. The scope can
   * cover related domains or shared infrastructure.
   */
  readonly scope: "unknown" | "domain" | "branch" | "zone" | "infrastructure";

  /**
   * Observation window in seconds. A zero interval represents the
   * absence of a selected measurement window.
   */
  readonly seconds: 0 | 60 | 600 | 3600 | 86400;

  /**
   * Intervention supported by the available series evidence.
   * Only the overall policy decision can apply the recommendation.
   */
  readonly proposed?: "verify_email" | "review" | "limit";
}

/**
 * Immutable policy for a single sending node. paused_providers contains
 * provider identifiers, which can cover several recipient domains. Cache
 * the document with its node and revision and recheck expiry at dispatch.
 */
export interface MailNodePolicy {
  readonly node_ref: string;
  readonly version: number;
  readonly expires_at: string;
  readonly enabled: boolean;
  readonly paused_providers: readonly string[];
}

/**
 * Use the same allowlist for request intake and the queue budget. Adding a
 * service template here would permit anonymous users to consume its quota.
 */
export const publicPurposes = ["register", "exchange", "reset", "change", "support"] as const;
/**
 * Only a trusted application worker may initiate a service message.
 * Its budget is kept separate from user-triggered registration mail.
 */
export const servicePurposes = ["payment", "security", "restore"] as const;

/**
 * Server-selected identifiers for one message. recipient is the private
 * recipient digest, subject and operation are application identifiers,
 * and valid_until is an absolute Unix time in seconds. Changing any field
 * changes the resulting message identity and confirmation proof.
 */
export interface MailContext {
  project: string;
  recipient: string;
  subject: string;
  operation: string;
  purpose: (typeof publicPurposes)[number] | (typeof servicePurposes)[number];
  valid_until: number;
}

/**
 * Supported purpose of an anonymous mail request. Derive it from the trusted endpoint to
 * enforce separate delivery budgets.
 */
export type PublicMailPurpose = (typeof publicPurposes)[number];

/**
 * Payload passed to the application's public mail queue. It contains
 * references, purpose and domain. Resolve the recipient from private
 * application state in the worker using the original operation reference.
 */
export interface MailIntakeJob {
  attempt: string;
  operation_ref: string;
  purpose: PublicMailPurpose;
  address_ref: string;
  family_version: "family-v2";
  family_v2_ref: string;
  domain: string;
}

/**
 * Closed set of delivery causes. Sender reputation, routing failures and recipient
 * capacity have different remediation paths and must remain distinct.
 */
export type DeliveryCategory =
  | "invalid_recipient"
  | "mailbox_full"
  | "policy"
  | "routing"
  | "temporary"
  | "other_bounce"
  | "spf"
  | "dkim"
  | "dmarc"
  | "reputation";
