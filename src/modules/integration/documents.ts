import { integrationSDK } from "../../core/protocol/context.js";
import { validAssessment } from "../checks/validation.js";
import { validEvent } from "../events/validation.js";
import { acceptsDocument } from "../../core/protocol/input.js";
import type { Assessment } from "../checks/input.js";
import type { EventSource, EventMessage } from "../events/types.js";
import type { RouteCode } from "../../core/protocol/routes.js";

/**
 * Keep nested application data stable once a worker has prepared the
 * command. A later write to an hourly counter or mailbox object must not
 * alter the operation whose digest was persisted in the journal.
 */
function snapshot<T>(input: T, error: string): T {
  try {
    return structuredClone(input);
  } catch {
    throw new TypeError(error);
  }
}

/**
 * Add the site's integration context only when requested. The returned assessment keeps
 * the caller's original object unchanged for independent operations.
 */
export function integrationAssessment<T extends Assessment>(input: T, route: RouteCode) {
  const value = {
    ...snapshot(input, "invalid_assessment_context"),
    schema_version: 1 as const,
    sdk_version: integrationSDK,
    route_code: route,
  };
  if (!acceptsDocument(value, validAssessment)) {
    throw new TypeError("invalid_assessment_context");
  }
  return value;
}

/**
 * Attach a position allocated by the server queue at persistence time. Retries must retain
 * that position so the receiver can detect gaps and duplicates.
 */
export function integrationEvent<T extends EventMessage>(
  event: T,
  route: RouteCode,
  stream: string,
  sequence: number,
  source: EventSource = "backend",
  evidence?: string,
) {
  const value = {
    ...snapshot(event, "invalid_event_context"),
    schema_version: 1 as const,
    sdk_version: integrationSDK,
    route_code: route,
    stream_ref: stream,
    sequence,
    event_source: source,
    ...(evidence === undefined ? {} : { evidence_ref: evidence }),
  };
  if (!acceptsDocument(value, validEvent)) {
    throw new TypeError("invalid_event_context");
  }
  return value;
}
