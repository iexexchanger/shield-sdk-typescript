import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { validID } from "../../core/validation/values.js";
import { validAssessment } from "../checks/validation.js";
import { acceptsDocument } from "../../core/protocol/input.js";
import { integrationAssessment } from "../integration/documents.js";
import { entries } from "./context.js";
import type { RegistrationBenefit, RegistrationEntry } from "./types.js";
import type { Assessment } from "../checks/input.js";
import type { Mail } from "../mail/identity.js";

/**
 * Session operations are restricted to registration assessments. The privilege
 * transition separately enforces the presence of a private mailbox reference.
 */
type Signup = Extract<Assessment, { action: "auth.register" }>;

/**
 * An action recorded by the server and the elapsed milliseconds since
 * the start of this form session. Preserve nondecreasing times for up to
 * 16 steps so the derived reference reflects the observed sequence.
 */
type ServerStep = readonly ["open" | "edit" | "submit" | "verify" | "finish", number];

/**
 * Server-side issuer for a project, form and registration entry point.
 * The proof carries an expiry and supports deterministic identifiers for
 * signup, mail and account follow-up. Store the attempt and single-use
 * state in the application. This issuer does not track consumed proofs.
 */
export class RegistrationSession {
  readonly #key: string;
  readonly #scope: string;
  readonly #entry: RegistrationEntry;
  readonly #project: string;

  /**
   * Scope signed proofs to the trusted project, form and entry point. Use a private
   * application key containing at least 32 bytes.
   */
  constructor(key: string, project: string, form: string, entry: RegistrationEntry) {
    if (
      typeof key !== "string" ||
      Buffer.byteLength(key) < 32 ||
      !validID(project) ||
      !validID(form) ||
      !entries.includes(entry)
    ) {
      throw new TypeError("invalid_registration_settings");
    }
    this.#key = key;
    this.#project = project;
    this.#scope = ["registration-v1", project, form, entry].join("\0");
    this.#entry = entry;
  }

  /**
   * Check whether this session belongs to the configured project. This guards adapters
   * against accidentally correlating two independent sites.
   */
  belongsTo(project: string): boolean {
    return this.#project === project;
  }

  /**
   * Issue an independent proof with a lifetime in seconds, defaulting to
   * 15 minutes. The accepted range is 60 through 1,800 seconds. Reuse
   * the proof for this visit so all handlers derive the same identity.
   */
  issue(lifetime = 900) {
    if (!Number.isInteger(lifetime) || lifetime < 60 || lifetime > 1800) {
      throw new TypeError("invalid_registration_lifetime");
    }
    const body = randomBytes(32).toString("hex") + "." + (Math.floor(Date.now() / 1000) + lifetime);
    return body + "." + this.#digest("proof", body);
  }

  /**
   * Validate the proof under the current form's scope and reject expired
   * visits. The returned identifiers are deterministic for that proof.
   * The application must consume a one-time action atomically because
   * reading the identity alone leaves the proof reusable.
   */
  identity(proof: string) {
    const parts =
      typeof proof === "string" && /^([a-f0-9]{64}\.([0-9]{10}))\.([a-f0-9]{64})$/.exec(proof);
    if (
      !parts ||
      !parts[1] ||
      !parts[3] ||
      !timingSafeEqual(Buffer.from(parts[3]), Buffer.from(this.#digest("proof", parts[1]))) ||
      Number(parts[2]) <= Date.now() / 1000
    ) {
      throw new TypeError("invalid_registration_session");
    }
    return {
      expires: Number(parts[2]),
      attempt_id: this.#digest("signup", parts[1]),
      flow_id: this.#digest("flow", parts[1]),
      mail_attempt: this.#digest("mail", parts[1]),
      session_ref: this.#digest("session", parts[1]),
      user_ref: this.#digest("account", parts[1]),
    };
  }

  /**
   * Build the private signup workflow from a valid proof, mailbox domain
   * and address reference. A supplied network must also use references.
   * For a simple IP-only registration use checks.screen. This workflow
   * needs mailbox evidence for a later privilege assessment.
   */
  signup(
    proof: string,
    email: Mail,
    channel: Assessment["channel"],
    network?: Assessment["network"],
    steps: readonly ServerStep[] = [],
  ) {
    const ids = this.identity(proof);
    if (
      !("address_ref" in email) ||
      !email.domain ||
      email.address !== undefined ||
      network?.ip !== undefined
    ) {
      throw new TypeError("registration_requires_references");
    }
    const input: Signup = {
      action: "auth.register",
      attempt_id: ids.attempt_id,
      flow_id: ids.flow_id,
      occurred_at: new Date().toISOString(),
      channel,
      actor: { type: "new", session_ref: ids.session_ref, user_ref: ids.user_ref },
      email,
      registration: {
        stage: "signup",
        entry: this.#entry,
        ...(steps.length ? { sequence_ref: this.#sequence(steps) } : {}),
      },
      ...(network ? { network } : {}),
    };
    return integrationAssessment(
      input,
      this.#entry === "invitation" ? "invitation" : "registration",
    );
  }

  /**
   * Prepare the first benefit request from a persisted private signup.
   * The command identifier distinguishes a new benefit operation from a
   * retry. The original attempt, flow, account and recipient link the new
   * assessment to the signup without accepting another anonymous form.
   */
  privilege(
    signup: Signup,
    benefit: RegistrationBenefit,
    command: string,
    network?: Assessment["network"],
    target?: string,
  ) {
    if (
      !validID(command) ||
      network?.ip !== undefined ||
      !acceptsDocument(signup, validAssessment) ||
      signup.registration?.stage !== "signup" ||
      signup.registration.entry !== this.#entry ||
      !signup.actor?.user_ref ||
      !signup.email ||
      !("address_ref" in signup.email) ||
      !signup.flow_id ||
      !signup.channel ||
      !signup.route_code
    ) {
      throw new TypeError("invalid_registration_origin");
    }
    return integrationAssessment(
      {
        action: "auth.register",
        attempt_id: this.#digest("privilege", signup.attempt_id + "." + command),
        flow_id: signup.flow_id,
        occurred_at: new Date().toISOString(),
        channel: signup.channel,
        actor: { type: "user", user_ref: signup.actor.user_ref },
        email: signup.email,
        registration: {
          entry: this.#entry,
          stage: "privilege",
          origin_attempt_id: signup.attempt_id,
          benefit,
          ...(target !== undefined ? { target_ref: target } : {}),
        },
        ...(network ? { network } : {}),
      },
      signup.route_code,
    );
  }

  /**
   * Convert elapsed millisecond offsets to coarse gaps before deriving
   * the form sequence reference. Reject decreasing offsets and sessions
   * longer than 30 minutes. The caller keeps the original timing data.
   */
  #sequence(steps: readonly ServerStep[]) {
    if (!Array.isArray(steps) || steps.length > 16) {
      throw new TypeError("invalid_registration_sequence");
    }
    let previous = 0;
    const parts: string[] = [];
    for (const step of steps) {
      if (
        !Array.isArray(step) ||
        step.length !== 2 ||
        !["open", "edit", "submit", "verify", "finish"].includes(step[0]) ||
        !Number.isInteger(step[1]) ||
        step[1] < previous ||
        step[1] > 1800000
      ) {
        throw new TypeError("invalid_registration_sequence");
      }
      const gap = step[1] - previous;
      const bucket = gap < 1000 ? 0 : gap < 5000 ? 1 : gap < 30000 ? 2 : 3;
      parts.push(step[0] + ":" + bucket);
      previous = step[1];
    }
    return this.#digest("sequence", parts.join(","));
  }

  /**
   * Produce a scoped form reference for local ownership checks. Use it to reject records
   * created by another form before reusing their evidence.
   */
  scope() {
    return this.#digest("scope", "");
  }

  /**
   * Partition references by the form's scope and intended use. A value issued for one
   * purpose cannot serve as a valid proof for another.
   */
  #digest(kind: string, value: string) {
    return createHmac("sha256", this.#key)
      .update([this.#scope, kind, value].join("\0"))
      .digest("hex");
  }
}
