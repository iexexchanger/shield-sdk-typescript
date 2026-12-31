import { ShieldError } from "../../error.js";
import type { Pipeline } from "../../core/http/pipeline.js";
import type { EventReceipt, EventMessage } from "./types.js";
import type { Language } from "../../core/protocol/context.js";
import { record, validID } from "../../core/validation/values.js";
import { validEvent } from "./validation.js";

/**
 * Bind the acknowledgment to the submitted event. A receipt for another attempt cannot
 * close this outbox entry even when its status indicates success.
 */
function accepted(body: unknown, id: unknown): body is EventReceipt {
  return record(body) && body.code === "event_accepted" && validID(id) && body.event_id === id;
}

/**
 * Bind the source's credential once for a worker that delivers outcomes.
 * The recorded event retains the policy revision that governed the action
 * even if the project has moved to a newer revision since then.
 */
export function eventSender(session: Pipeline) {
  const { project, execute } = session;
  return Object.freeze({
    /**
     * Submit a recorded outcome or a closed-hour summary. After a lost
     * response, resend the same event under its original key. A successful
     * return confirms that the API accepted that particular event ID.
     */
    send(input: EventMessage, key: string, language?: Language): Promise<EventReceipt> {
      return execute({
        path: "events",
        key,
        language,

        /**
         * Use the event's historical revision for delayed delivery. The current
         * connection supplies its own site scope and preferred language.
         */
        payload() {
          if (!record(input)) {
            throw new TypeError("invalid_event");
          }
          return { ...input, domain: project.domain, language: language ?? project.language };
        },
        validate: validEvent,

        /**
         * A response for a different event cannot close this outbox task.
         * Use the identifier that actually reached the wire for the comparison.
         */
        decode(reply, sent, selected): EventReceipt {
          if (!accepted(reply, sent.event_id)) {
            throw new ShieldError("invalid_ack", 0, false, 0, selected);
          }
          return reply;
        },
      });
    },
  });
}
