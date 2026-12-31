import { createHash } from "node:crypto";
import { prepareProfile, type ActionProfile } from "./profiles.js";
import { ShieldError } from "../../error.js";
import { siteEventScopes } from "../diagnostics/site.js";
import { integrationSDK } from "../../core/protocol/context.js";
import { integrationAssessment, integrationEvent } from "./documents.js";
import type { LocalSQL } from "../exchange/types.js";
import { windowCounters } from "../events/context.js";
import { deliverNext, type EventSender, validQueuedEvent } from "./outbox.js";
import { journalRecord } from "./journal-record.js";
import { validCounters, validID } from "../../core/validation/values.js";
import type { RouteCode } from "../../core/protocol/routes.js";
import type { Action } from "../../core/protocol/context.js";
import type { Assessment } from "../checks/input.js";
import type { EventSource, Outcome, WindowEvent } from "../events/types.js";

/**
 * Maximum additional units for a single initial assessment in its current
 * journal state. A zero estimate can indicate an already applied decision
 * or a conflicting operation. Inspect the state before deciding what to do.
 */
export type CheckEstimate =
  | { state: "new" | "prepared" | "transmitted"; max_units: 1 }
  | { state: "applied" | "completed" | "conflict"; max_units: 0 };

/**
 * PostgreSQL-backed journal for the site's own transaction boundary. Persist business
 * events and outbox entries together, then deliver through a transport scoped to the event
 * source.
 */
export class IntegrationJournal {
  readonly #db: LocalSQL;
  readonly #project: string;
  readonly #stream: string;

  /**
   * Bind one site database connection to its project and event stream. Keep the stream
   * identifier stable when restarting workers.
   */
  constructor(db: LocalSQL, project: string, stream: string) {
    if (!validID(project) || !validID(stream)) {
      throw new TypeError("invalid_journal_configuration");
    }
    this.#db = db;
    this.#project = project;
    this.#stream = stream;
  }

  /**
   * Inspect the journal before starting an attempt. Reading the estimate neither calls the
   * remote API nor grants permission to execute the business operation.
   */
  async preflight(input: Assessment, route: RouteCode): Promise<CheckEstimate> {
    const { scope } = this.#initial(input, route);
    const state = await this.#db.scalar(
      "SELECT shield_client.check_state($1,$2,$3,$4,$5,$6)",
      scope,
    );
    switch (state) {
      case "new":
      case "prepared":
      case "transmitted":
        return { state, max_units: 1 };
      case "applied":
      case "completed":
      case "conflict":
        return { state, max_units: 0 };
      default:
        throw new TypeError("invalid_journal_result");
    }
  }

  /**
   * Register entry into the handler before evaluating the request. Reconciliation needs an
   * initial record even if the site fails before obtaining a decision.
   */
  async begin(input: Assessment, route: RouteCode): Promise<Assessment> {
    const { value, scope } = this.#initial(input, route);
    await this.#db.scalar("SELECT shield_client.begin_check($1,$2,$3,$4,$5,$6)", scope);
    return value;
  }

  /**
   * Bind the serialized profile digest to the initial attempt. The journal
   * stores the digest and routing fields. Save the returned assessment and
   * key in the application's job so a worker can replay the original bytes.
   */
  async beginProfile(profile: ActionProfile, input: Assessment) {
    const assessment = prepareProfile(profile, input);
    const { scope } = this.#initial(assessment, assessment.route_code);
    const digest = createHash("sha256").update(JSON.stringify(assessment)).digest("hex");
    const state = await this.#db.scalar("SELECT shield_client.bind_check($1,$2,$3,$4,$5,$6,$7)", [
      ...scope,
      digest,
    ]);
    if (state !== "recorded") {
      throw new Error("invalid_journal_result");
    }
    const identity = createHash("sha256")
      .update(this.#project)
      .update("\0")
      .update(assessment.attempt_id)
      .digest("hex");
    return { assessment, idempotency_key: "req_" + identity };
  }

  /**
   * Read reconciliation gaps, held events and stale claims for this project.
   * Set graceSeconds to the delay normally tolerated by the site, between
   * one minute and seven days. Invalid or missing counters reject the read.
   */
  async health(graceSeconds = 3600) {
    if (!Number.isInteger(graceSeconds) || graceSeconds < 60 || graceSeconds > 604800) {
      throw new TypeError("integration_health_window");
    }
    const query = "SELECT shield_client.journal_health($1,$2)::text";
    const raw = await this.#db.scalar(query, [this.#project, graceSeconds]);
    const data = journalRecord(raw);
    const fields = [
      "missing_submission",
      "missing_decision",
      "missing_outcome",
      "transport_errors",
      "pending",
      "stale_leases",
      "held",
      "recovered",
    ] as const;
    if (Object.keys(data).length !== fields.length || !validCounters(data, fields)) {
      throw new Error("invalid_journal_result");
    }
    return data;
  }

  /**
   * Ask the database to return up to 100 recoverable tasks to the queue.
   * The result is the number requeued. Run delivery separately and inspect
   * permanent rejections before considering further action.
   */
  async recover(batch = 25): Promise<number> {
    if (!Number.isInteger(batch) || batch < 1 || batch > 100) {
      throw new TypeError("integration_recovery_batch");
    }
    const raw = await this.#db.scalar("SELECT shield_client.recover_events($1,$2)", [
      this.#project,
      batch,
    ]);
    if (!/^\d+$/.test(raw) || Number(raw) > batch) {
      throw new Error("invalid_journal_result");
    }
    return Number(raw);
  }

  /**
   * Share the same identity and route validation during admission and reconciliation. A
   * replay cannot count a different operation as the original attempt.
   */
  #initial(input: Assessment, route: RouteCode) {
    const value = integrationAssessment(input, route);
    if (!value.attempt_id || !value.channel || (value.step ?? "initial") !== "initial") {
      throw new TypeError("initial_attempt_required");
    }
    const scope = [
      this.#project,
      value.attempt_id,
      value.action,
      route,
      value.channel,
      integrationSDK,
    ];
    return { value, scope };
  }

  /**
   * Number transmissions from one and preserve their order. Record a technical failure
   * separately so a retry cannot appear as another business action.
   */
  async transmit(attempt: string, number: number, error = false): Promise<void> {
    await this.#db.scalar("SELECT shield_client.transmission($1,$2,$3,$4)", [
      this.#project,
      attempt,
      number,
      error ? "true" : "false",
    ]);
  }

  /**
   * Enqueue the event inside the transaction that produced the business outcome. Otherwise a
   * rollback could leave an orphan receipt or lose the event entirely.
   */
  async enqueue(
    event: Outcome,
    route: RouteCode,
    source: EventSource = "backend",
    evidence?: string,
  ): Promise<number> {
    if (this.#db.inTransaction !== true) {
      throw new Error("event_transaction_required");
    }
    if (Object.is(event.type, "integration.window")) {
      throw new Error("window_requires_snapshot");
    }
    return this.#append(integrationEvent(event, route, this.#stream, 1, source, evidence));
  }

  /**
   * Read a closed hour without publishing an event. Supply the start as
   * Unix seconds aligned to an hour. The submitted count bounds the units
   * for this action, route and channel in that window.
   */
  async estimateHour(
    action: Action,
    route: RouteCode,
    channel: Assessment["channel"],
    hour: number,
  ) {
    const { window } = await this.#hourWindow(action, route, channel, hour, 1);
    return { ...window, max_units: window.submitted };
  }

  /**
   * Capture the counters for a completed UTC hour and enqueue one summary
   * under the supplied policy revision. Use the same hour start, route and
   * channel as the estimate. The returned number is the stream position.
   */
  async closeHour(
    action: Action,
    route: RouteCode,
    channel: Assessment["channel"],
    hour: number,
    version: number,
  ): Promise<number> {
    return this.#append(await this.#hourWindow(action, route, channel, hour, version));
  }

  /**
   * Validate the same aggregate structure for estimation and publication. Diverging rules
   * here could approve a summary that the delivery path cannot send.
   */
  async #hourWindow(
    action: Action,
    route: RouteCode,
    channel: Assessment["channel"],
    hour: number,
    version: number,
  ) {
    if (!Number.isSafeInteger(hour) || hour % 3600 !== 0) {
      throw new TypeError("invalid_hour");
    }
    const start = new Date(hour * 1000).toISOString().replace(".000Z", "Z");
    const scope = [this.#project, action, route, channel, integrationSDK, start];
    const raw = await this.#db.scalar(
      "SELECT shield_client.hour_counts($1,$2,$3,$4,$5,$6)::text",
      scope,
    );
    const counts = journalRecord(raw);
    if (
      Object.keys(counts).length !== windowCounters.length ||
      !validCounters(counts, windowCounters, 10_000_000)
    ) {
      throw new TypeError("invalid_journal_result");
    }
    const value: WindowEvent = {
      event_id: "w_" + createHash("sha256").update(scope.join("\0")).digest("hex"),
      type: "integration.window",
      policy_version: version,
      action,
      occurred_at: new Date().toISOString(),
      window: { starts_at: start, channel, ...counts },
    };
    return integrationEvent(value, route, this.#stream, 1);
  }

  /**
   * Select the sender by source scope after claiming the next event.
   * An absent sender produces a permanent delivery failure. Supply keys
   * with every required grant, including local.denied for local denials.
   */
  async deliverScoped(clients: ReadonlyMap<string, EventSender>): Promise<string> {
    return this.deliver({
      /**
       * Resolve the grant only after the lease identifies the event. A worker
       * may claim a different source on every iteration of its delivery loop.
       */
      async send(event, key) {
        const [scope] = siteEventScopes(event);
        const sender = scope && clients.get(scope);
        if (!sender) {
          throw new ShieldError("invalid_event_source");
        }
        return sender.send(event, key);
      },
    });
  }

  /**
   * Lease one document without holding a transaction during the network call. If the worker
   * crashes, a successor can replay the same payload, but a mismatched receipt must not mark
   * it as delivered.
   */
  deliver(client: EventSender): Promise<string> {
    return deliverNext(this.#db, this.#project, client);
  }

  /**
   * Validate the envelope with a temporary position, then remove it before serialization.
   * PostgreSQL allocates the actual sequence number when persisting the message.
   */
  async #append(document: ReturnType<typeof integrationEvent>): Promise<number> {
    if (!validQueuedEvent(document)) {
      throw new TypeError("invalid_journal_event");
    }
    const payload: Partial<typeof document> = { ...document };
    delete payload.sequence;
    const result = await this.#db.scalar("SELECT shield_client.enqueue_event($1,$2::jsonb)", [
      this.#project,
      JSON.stringify(payload),
    ]);
    const position = Number(result);
    if (!Number.isSafeInteger(position) || position < 1) {
      throw new Error("invalid_journal_result");
    }
    return position;
  }
}
