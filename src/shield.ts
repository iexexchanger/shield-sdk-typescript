import type { Config } from "./core/configuration/options.js";
import { fromEnvironment as readSettings } from "./core/configuration/environment.js";
import { resolveConnection } from "./core/configuration/settings.js";
import { createPipeline } from "./core/http/pipeline.js";
import { checkTools, connectedChecks } from "./modules/checks/api.js";
import { diagnosticTools, connectedDiagnostics } from "./modules/diagnostics/api.js";
import { eventSender } from "./modules/events/api.js";
import { exchangeTools } from "./modules/exchange/api.js";
import { exportJobs } from "./modules/exports/api.js";
import { integrationTools } from "./modules/integration/api.js";
import { mailTools, connectedMail } from "./modules/mail/api.js";
import { networkTools } from "./modules/network/api.js";
import { registrationTools } from "./modules/registration/api.js";
import { reportTools, connectedReports } from "./modules/reports/api.js";
import { webhooksTools } from "./modules/webhooks/api.js";

/**
 * Local operations available on every instance. These modules depend on
 * server observations, application secrets or a database connection supplied
 * by the caller. They never inherit the API key from a connected site.
 */
type ApplicationTools = {
  /**
   * Build an intent from a server quote. The application claims and
   * releases reservations through its own database connection.
   */
  readonly exchange: ReturnType<typeof exchangeTools>;

  /**
   * Prepare routed documents and open a journal in the site's database.
   * Pass an authorized event sender explicitly when draining its outbox.
   */
  readonly integration: ReturnType<typeof integrationTools>;

  /**
   * Resolve the peer observed by the application server before deriving
   * project-specific IP references or consulting a local prefix directory.
   */
  readonly network: ReturnType<typeof networkTools>;

  /**
   * Issue signed form proofs, capture signup evidence and prepare a later
   * privilege request linked to the original registration attempt.
   */
  readonly registration: ReturnType<typeof registrationTools>;

  /**
   * Verify subscription events and provider callbacks using their original
   * body bytes. Each source has its own signing secret and event identity.
   */
  readonly webhooks: ReturnType<typeof webhooksTools>;
};

/**
 * Construct the capabilities that never receive the HTTP connection.
 * Each session, permit or journal created through these factories belongs
 * to its caller and cannot change the settings of another site.
 */
function applicationTools(): ApplicationTools {
  return {
    exchange: exchangeTools(),
    integration: integrationTools(),
    network: networkTools(),
    registration: registrationTools(),
    webhooks: webhooksTools(),
  };
}

/**
 * Create offline tools without reading process.env or initializing an HTTP
 * sender. A queue producer can prepare a durable assessment here and hand
 * it to a separately configured worker for submission.
 */
function local(): LocalShield {
  return Object.freeze({
    ...applicationTools(),
    checks: checkTools("en"),
    diagnostics: diagnosticTools(),
    mail: mailTools(),
    reports: reportTools(),
  });
}

/**
 * Bind one project's HTTPS endpoint, API key and policy expectations.
 * Configuration is checked synchronously before the first request. Omitted
 * settings select live enforcement at revision 1, a three-second deadline
 * and no automatic retries. Create a new instance when rotating credentials.
 */
function connect(settings: Config): Shield {
  const session = createPipeline(resolveConnection(settings));
  return Object.freeze({
    ...applicationTools(),
    checks: connectedChecks(session),
    diagnostics: connectedDiagnostics(session),
    events: eventSender(session),
    exports: exportJobs(session),
    mail: connectedMail(session),
    reports: connectedReports(session),
  });
}

/**
 * Read SHIELD_URL, SHIELD_API_KEY, SHIELD_MODE and SHIELD_POLICY_VERSION
 * together. An explicit settings map replaces process.env completely, so a
 * missing value fails configuration instead of inheriting another site's key.
 */
function fromEnvironment(
  settings: Readonly<Record<string, string | undefined>> = process.env,
): Shield {
  return connect(readSettings(settings));
}

/**
 * An authenticated site with read-only modules. Pass just Shield["checks"]
 * to a handler that screens visitors. Each detached operation retains the
 * connection selected here across concurrent calls and retries.
 */
export type Shield = ApplicationTools & {
  /**
   * Submit one assessment for an action, or inspect a single signal.
   * Only an assessment returns a decision for the application to apply.
   */
  readonly checks: ReturnType<typeof connectedChecks>;

  /**
   * Check a closed reporting window locally before publishing its totals.
   * Keep individual customer records in the site's own journal.
   */
  readonly diagnostics: ReturnType<typeof connectedDiagnostics>;

  /**
   * Send a recorded outcome or a completed hour. Match the returned event
   * identifier before removing the corresponding pending delivery.
   */
  readonly events: ReturnType<typeof eventSender>;

  /**
   * Create, inspect, download and cancel report exports. Persist a separate
   * operation key for each creation and cancellation that may be retried.
   */
  readonly exports: ReturnType<typeof exportJobs>;

  /**
   * Prepare mailbox references locally and synchronize sender policies.
   * Acknowledge a policy revision only after the worker has stored it.
   */
  readonly mail: ReturnType<typeof connectedMail>;

  /**
   * Read project measurements and traverse a stable report snapshot.
   * Keep each cursor with its original selection until the traversal ends.
   */
  readonly reports: ReturnType<typeof connectedReports>;
};

/**
 * Offline dependency for workers that prepare evidence, estimate usage
 * or verify signed callbacks. The type omits network submission methods,
 * so a job that sends a request must receive an explicit connection.
 */
export type LocalShield = ApplicationTools & {
  /**
   * Create an assessment with stable identifiers or recheck an existing
   * decision at commit time. Neither operation contacts the service.
   */
  readonly checks: ReturnType<typeof checkTools>;

  /**
   * Inspect coverage gaps and determine the event scopes needed by the
   * delivery worker before assigning a credential to that worker.
   */
  readonly diagnostics: ReturnType<typeof diagnosticTools>;

  /**
   * Derive recipient references and operate the local message queue.
   * Policy evaluation requires a snapshot already held by the worker.
   */
  readonly mail: ReturnType<typeof mailTools>;

  /**
   * Forecast consumption from estimated volumes. The forecast does not
   * read the project's billing ledger or reserve capacity.
   */
  readonly reports: ReturnType<typeof reportTools>;
};

/**
 * Create an isolated SDK instance from trusted configuration or request the
 * offline capabilities. The factory itself holds no credentials or session state.
 */
export const Shield = Object.freeze({ connect, fromEnvironment, local });
