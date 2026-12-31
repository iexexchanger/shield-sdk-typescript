import type { Decision } from "../../core/protocol/context.js";
import type { DeliveryCategory } from "../mail/types.js";
import type { EventMetadata } from "./metadata.js";

/**
 * Closed list used by both the typed outcome and wire validation. A reconciliation
 * window has its own shape and can never represent an individual customer action.
 */
export const outcomeTypes = [
  "local.denied",
  "decision.applied",
  "account.created",
  "exchange.created",
  "exchange.paid",
  "exchange.completed",
  "exchange.expired",
  "exchange.cancelled",
  "reserve.held",
  "reserve.released",
  "email.sent",
  "email.delivered",
  "email.bounced",
  "email.complaint",
  "email.verified",
  "account.activated",
  "account.useful",
  "privilege.granted",
  "account.abuse",
  "account.reversed",
] as const;

/**
 * Business fact observed by the site or an authorized provider. Reference
 * the original flow, attempt and policy revision. Record a recommendation
 * as applied only after the application actually performed that action.
 */
export interface Outcome extends EventMetadata {
  /**
   * Fact established by a server handler, operator or delivery source.
   * Choose the event source according to who observed the outcome.
   */
  type: (typeof outcomeTypes)[number];

  /**
   * Identifier of the decision associated with this outcome, when
   * available. A local denial may occur before a decision exists.
   */
  assessment_id?: string;

  /**
   * Workflow shared by this outcome and its originating attempt.
   * Preserve it when a separate worker reports a later business fact.
   */
  flow_id: string;

  /**
   * Reference to the site's original business attempt. Several
   * independent outcomes can share it while retaining unique event IDs.
   */
  attempt_id: string;

  /**
   * Private identifier of the outgoing message associated with this
   * event. The recipient address remains in the site's delivery system.
   */
  message_ref?: string;

  /**
   * Enhanced SMTP status from an authenticated bounce notification.
   * The optional delivery category must agree with this code.
   */
  delivery_status?: string;

  /**
   * Normalized cause of delivery failure. Use it when a trusted
   * provider reports a cause without an enhanced SMTP status.
   */
  delivery_category?: DeliveryCategory;

  /**
   * Project-specific sender reference for email.sent. Supply it
   * together with template_ref for the same dispatch.
   */
  sender_ref?: string;

  /**
   * Private reference to the template actually sent to the recipient.
   * Template body and parameters remain within the mail worker.
   */
  template_ref?: string;

  /**
   * Decision the application actually enforced. A shadow recommendation
   * that the application did not apply cannot supply this value.
   */
  applied_decision?: Decision;

  /**
   * Whether the site created the order. Distinguish a confirmed
   * negative outcome from a missing business record.
   */
  order_created?: boolean;

  /**
   * Recorded result of account creation where this flag is permitted.
   * An account.created event already expresses the fact through its type.
   */
  account_created?: boolean;

  /**
   * Private account reference for a versioned creation event. Use it
   * to link activity without sending the local account identifier.
   */
  account_ref?: string;

  /**
   * Whether the application actually reserved funds. A quote or a
   * recommendation to admit the order is insufficient evidence.
   */
  reserve_held?: boolean;
}
