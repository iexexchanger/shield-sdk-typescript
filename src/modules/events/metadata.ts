import type { Action } from "../../core/protocol/context.js";
import type { RouteCode } from "../../core/protocol/routes.js";

/**
 * System that observed the outcome. Use a credential granted for that
 * source. For example, a payment worker can report a completed exchange,
 * while a delivery worker reports a bounce for a dispatched message.
 */
export type EventSource = "backend" | "payment" | "delivery" | "operator";

/**
 * Shared integration fields assigned when an event is persisted. Retries keep the original
 * source and sequence position.
 */
export interface EventMetadata {
  /**
   * Unique identity of this event. A retry must retain its ID so the
   * worker can match the acknowledgment to the pending entry.
   */
  event_id: string;

  /**
   * Business action that generated the event or aggregate. It must
   * agree with the route selected by the application's handler.
   */
  action: Action;

  /**
   * Time the site observed the event. A queued delivery keeps this
   * timestamp even when a worker submits the message hours later.
   */
  occurred_at: string;

  /**
   * Project policy revision associated with the original operation.
   * A later policy change must not rewrite the event's history.
   */
  policy_version: number;

  /**
   * Revision of the integration fields. Stream and source metadata
   * require the versioned event format.
   */
  schema_version?: 1;

  /**
   * Entry point associated with the action. Use the same route when
   * reconciling outcomes with the corresponding attempt counts.
   */
  route_code?: RouteCode;

  /**
   * Producer release stored with the original record. A newer outbox
   * worker can deliver that record without claiming to have created it.
   */
  sdk_version?: string;

  /**
   * System responsible for observing the fact. Select a delivery
   * credential authorized for this source and event type.
   */
  event_source?: EventSource;

  /**
   * Identifies the source stream whose sequence is being reported.
   * A position can only be interpreted within its own stream.
   */
  stream_ref?: string;

  /**
   * Positive position assigned when persisting the event. Keep the
   * same sequence for retries so consumers can detect duplicates.
   */
  sequence?: number;

  /**
   * Private digest linking an outcome to evidence kept by the site.
   * Keep the underlying account or operator record off the wire.
   */
  evidence_ref?: string;
}
