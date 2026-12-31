import type { LocalizedResponse } from "../../core/protocol/context.js";
import type { Outcome } from "./outcome.js";
import type { WindowEvent } from "./window.js";

export type { EventSource } from "./metadata.js";
export type { Outcome } from "./outcome.js";
export type { WindowEvent } from "./window.js";

/**
 * Confirmation that Shield accepted the event identified by event_id.
 * A worker can complete that delivery after the identifier matches its
 * outbox entry. Acknowledgment says nothing about later business outcomes.
 */
export interface EventReceipt extends LocalizedResponse {
  /**
   * Positive acknowledgment from the events endpoint. Only this code
   * confirms that the service has accepted the submitted event.
   */
  readonly code: "event_accepted";

  /**
   * Identifier matched against the event submitted by the application.
   * Use it to finish the corresponding outbox task after delivery.
   */
  readonly event_id: string;
}

/**
 * One submission to the events endpoint. A window carries the closed interval's
 * counters and an outcome carries identifiers for a single business attempt.
 */
export type EventMessage = Outcome | WindowEvent;
