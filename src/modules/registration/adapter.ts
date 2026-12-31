import type { LocalNetworkReader, Network } from "../network/types.js";
import type { RegistrationDiagnostics } from "./types.js";
import { prepareMail } from "../mail/mail-profile.js";
import { networkFeatures } from "../network/references.js";
import { publicOrigin } from "../network/origin.js";
import { validID } from "../../core/validation/values.js";
import { integrationAssessment } from "../integration/documents.js";
import type { RegistrationSession } from "./session.js";
import type { Assessment, Behavior } from "../checks/input.js";

/**
 * Preserve the precise route, schema and registration evidence supplied by the
 * session issuer as the adapter attaches additional network observations.
 */
type Signup = ReturnType<RegistrationSession["signup"]>;

/**
 * Optional observations collected by server handlers during one form session. Leave
 * missing fields unset to distinguish unknown measurements from zero.
 */
type Capture = Pick<Behavior, "form_duration_ms" | "session_age_seconds" | "previous_attempts"> & {
  steps?: Parameters<RegistrationSession["signup"]>[4];
};

/**
 * Bind a server adapter to a single registration form. Only the mailbox may come from
 * submitted input, while session, route and network context must come from trusted
 * application state.
 */
export class RegistrationAdapter {
  readonly #secret: string;
  readonly #sessions: RegistrationSession;
  readonly #project: string;
  readonly #trustedProxies: readonly string[];
  readonly #directory: LocalNetworkReader | null;
  readonly #allowRawIp: boolean;

  /**
   * Configure a server-owned session, proxy boundary and optional local directory. Raw IP
   * transmission is an explicit alternative to private attribution.
   */
  constructor(
    sessions: RegistrationSession,
    secret: string,
    project: string,
    trustedProxies: readonly string[] = [],
    directory: LocalNetworkReader | null = null,
    allowRawIp = false,
  ) {
    if (
      typeof secret !== "string" ||
      Buffer.byteLength(secret) < 32 ||
      !sessions.belongsTo(project) ||
      typeof allowRawIp !== "boolean" ||
      (allowRawIp && directory !== null)
    ) {
      throw new TypeError("invalid_registration_adapter");
    }
    this.#secret = secret;
    this.#sessions = sessions;
    this.#project = project;
    this.#trustedProxies = [...trustedProxies];
    this.#directory = directory;
    this.#allowRawIp = allowRawIp;
  }

  /**
   * Derive a private mailbox and bind it to a verified form proof.
   * Supply the direct connection peer and server-measured timings.
   * The returned request is ready for assessment. Keep the separate
   * diagnostics locally to distinguish gaps from measured zero values.
   */
  capture(
    proof: string,
    address: string,
    channel: Assessment["channel"],
    peer: string | null,
    forwardedFor: string | null = null,
    session: Capture = {},
  ): { request: Signup; diagnostics: RegistrationDiagnostics } {
    const email = prepareMail(address, this.#secret, true, (message) => new TypeError(message));
    const input = this.#sessions.signup(proof, email, channel, undefined, session.steps);
    const diagnostics: RegistrationDiagnostics = {
      origin: "unavailable",
      category: this.#directory ? "unavailable" : "disabled",
      sequence: input.registration?.sequence_ref ? "measured" : "unavailable",
      form_duration_ms: "unavailable",
      session_age_seconds: "unavailable",
      previous_attempts: "unavailable",
    };
    for (const field of ["form_duration_ms", "session_age_seconds", "previous_attempts"] as const) {
      const value = session[field];
      if (value !== undefined && value !== null) {
        input.behavior ??= {};
        input.behavior[field] = value;
        diagnostics[field] = "measured";
      }
    }
    const origin = this.#origin(peer, forwardedFor, diagnostics);
    if (origin !== null) {
      diagnostics.origin = "measured";
      input.network = this.#allowRawIp
        ? { ip: origin }
        : networkFeatures(origin, null, [], this.#secret, this.#project);
      if (this.#directory) {
        const now = Math.floor(Date.parse(input.occurred_at) / 1000);
        Object.assign(input.network, this.#lookup(this.#directory, origin, now, diagnostics));
      }
    }
    const request = integrationAssessment(input, input.route_code);
    return { request, diagnostics };
  }

  /**
   * Resolve the public client address against the configured proxy boundary. Record missing
   * coverage when the connection does not identify a public origin.
   */
  #origin(peer: string | null, forwardedFor: string | null, diagnostics: RegistrationDiagnostics) {
    if (!peer) {
      diagnostics.reason = "no_peer";
      return null;
    }
    try {
      const origin = publicOrigin(peer, forwardedFor, this.#trustedProxies);
      if (!origin) {
        diagnostics.reason = "internal_address";
      }
      return origin;
    } catch (error) {
      if (
        !(error instanceof TypeError) ||
        !["invalid_network_address", "invalid_forwarded_chain"].includes(error.message)
      ) {
        throw error;
      }
      diagnostics.reason = error.message;
      return null;
    }
  }

  /**
   * Attach a directory category only when its observation is less
   * than five minutes old and no later than the signup. Missing entries,
   * stale data and read failures have distinct diagnostic states. A failed
   * lookup leaves the resolved address evidence available.
   */
  #lookup(
    reader: LocalNetworkReader,
    origin: string,
    now: number,
    diagnostics: RegistrationDiagnostics,
  ): Network {
    let record: ReturnType<LocalNetworkReader>;
    try {
      record = reader(origin);
    } catch {
      diagnostics.reason = "directory_unavailable";
      return {};
    }
    /*
     * A healthy directory can lack a matching range. Keep this condition distinct from a
     * failed lookup in local diagnostics.
     */
    if (record === null) {
      diagnostics.category = "no_match";
      return {};
    }
    /*
     * JavaScript callers can supply a reader without TypeScript checks. Narrow its result at
     * runtime before reading any network metadata.
     */
    if (typeof record !== "object" || Array.isArray(record)) {
      diagnostics.reason = "directory_unknown";
      return {};
    }
    if ("expired" in record) {
      diagnostics.category = "stale";
      return {};
    }
    if (
      !Number.isSafeInteger(record.observed_at) ||
      record.observed_at < 1 ||
      record.observed_at > now ||
      !validID(record.version) ||
      ![
        "datacenter",
        "mobile",
        "shared",
        "residential",
        "hosting",
        "proxy",
        "vpn",
        "corporate",
      ].includes(record.category)
    ) {
      diagnostics.reason = "directory_unknown";
      return {};
    }
    if (now - record.observed_at >= 300) {
      diagnostics.category = "stale";
      return {};
    }
    diagnostics.category = "measured";
    return {
      category: record.category,
      source: "local",
      source_version: record.version,
      observed_at: new Date(record.observed_at * 1000).toISOString().replace(".000Z", "Z"),
    };
  }
}
