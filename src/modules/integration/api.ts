import { integrationAssessment, integrationEvent } from "./documents.js";
import { integrationSDK } from "../../core/protocol/context.js";
import { IntegrationJournal } from "./journal.js";
import { missingProfileFields, prepareProfile } from "./profiles.js";
import type { LocalSQL } from "../exchange/types.js";

/**
 * Prepare site operations and maintain their local journal. Creating a record does
 * not transmit it, so delivery can follow the application's transaction boundary.
 */
export function integrationTools() {
  return Object.freeze({
    /**
     * Identify the SDK generation stored with an operation. Preserve this marker
     * when delivering records created before an application upgrade.
     */
    version: integrationSDK,

    /**
     * Take a private copy of a prepared request and attach the route,
     * schema and SDK release. The route must match the business action.
     * This function performs no database write or network submission.
     */
    assessment: integrationAssessment,

    /**
     * Bind a recorded outcome to its actual source, stream and sequence.
     * The copy owns any nested hourly counters. Reuse the bound document
     * when retrying a delivery after a worker restart.
     */
    event: integrationEvent,

    /**
     * Open a journal for one project and event stream. The supplied
     * database session must follow the site's transaction boundaries.
     * Queue outcomes inside the transaction and deliver them after commit.
     */
    journal(db: LocalSQL, project: string, stream: string): IntegrationJournal {
      return new IntegrationJournal(db, project, stream);
    },

    /**
     * Prepare a named workflow with private references only. Exchange
     * profiles require direction and operation references. The other
     * profiles need both a mailbox domain and a private address reference.
     */
    prepare: prepareProfile,

    /**
     * List the names of absent fields while a site prepares a private
     * workflow. An empty list confirms presence only. Call prepare to
     * validate the supplied values, action and route together.
     */
    missingProfileFields,
  });
}
