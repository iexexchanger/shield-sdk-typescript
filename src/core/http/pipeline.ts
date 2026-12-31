import { setTimeout as sleep } from "node:timers/promises";
import { ShieldError } from "../../error.js";
import type { ConnectionSettings, ProjectContext } from "../configuration/settings.js";
import type { Language } from "../protocol/context.js";
import { prepare, type Operation, type Request } from "../protocol/operation.js";
import type { JsonObject } from "../validation/values.js";
import { decodeEnvelope } from "./envelope.js";
import { sendOnce } from "./transport.js";

/**
 * Features see only the policy, language and an operation sender. Credentials
 * and the retry budget remain private to this connection's closure.
 */
export interface Pipeline {
  readonly project: ProjectContext;
  readonly language: Language;

  /**
   * Run one operation under its own deadline. Resolve with the feature's
   * checked result or reject without exposing the unverified wire response.
   */
  readonly execute: <Result>(operation: Operation<Result>) => Promise<Result>;
}

/**
 * Refuse expired work before dispatch and again after receipt validation.
 * All attempts spend the original monotonic budget, including backoff.
 */
function remaining(deadline: number, language: Language): number {
  const milliseconds = Math.floor(deadline - performance.now());
  if (milliseconds <= 0) {
    throw new ShieldError("deadline_exceeded", 0, true, 0, language);
  }
  return milliseconds;
}

/**
 * Retry only classified transport or service failures. A longer server pause
 * belongs to the application when it cannot fit within the remaining budget.
 * A rejected business receipt is never evaluated inside this retry loop.
 */
async function exchange(
  connection: ConnectionSettings,
  request: Request,
  deadline: number,
): Promise<JsonObject> {
  const { credentials, retry } = connection;
  let unconfirmed = false;

  for (let attempt = 0; ; attempt++) {
    const timeout = remaining(deadline, request.language);
    try {
      const reply = await sendOnce(credentials, request, timeout);
      return decodeEnvelope(credentials, request, reply);
    } catch (error) {
      if (!(error instanceof ShieldError)) {
        throw error;
      }
      if (error.message === "transport_failed") {
        remaining(deadline, request.language);
      }
      const needsReconciliation = error.recoveryAction() === "reconcile";
      const failure = unconfirmed && !needsReconciliation ? error.afterUnconfirmedAttempt() : error;
      if (!failure.retryable || attempt >= retry.maxRetries) {
        throw failure;
      }
      const jitter = Math.floor(Math.random() * 50);
      const pause = Math.max(failure.retryAfterMs, 60 * 2 ** attempt) + jitter;
      if (performance.now() + pause >= deadline) {
        throw failure;
      }
      unconfirmed ||= needsReconciliation;
      await sleep(pause);
    }
  }
}

/**
 * Construct the shared sender for one connection. Each invocation owns its
 * request bytes, retry budget and response decoder, so overlapping requests
 * can select different languages or keys on the same site.
 */
export function createPipeline(connection: ConnectionSettings): Pipeline {
  const { project, retry } = connection;
  const language = project.language ?? "en";

  /**
   * Prepare and validate the request before starting its network budget.
   * The feature decodes only the final successful envelope against the
   * original fields. Check the remaining time before releasing that result.
   */
  async function execute<Result>(operation: Operation<Result>): Promise<Result> {
    const { request, fields } = prepare(operation, language);
    const deadline = performance.now() + retry.deadlineMs;
    const reply = await exchange(connection, request, deadline);
    const result = operation.decode(reply, fields, request.language);
    remaining(deadline, request.language);
    return result;
  }

  return Object.freeze({ project, language, execute });
}
