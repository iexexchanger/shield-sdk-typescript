import { fingerprint } from "../../core/validation/schema.js";
import { type JsonObject, record } from "../../core/validation/values.js";

/**
 * Configured protection settings are independent of the final decision.
 * An observation policy cannot apply an intervention.
 */
const levels = ["observe", "gentle", "standard", "strict", "adaptive", "attack", "custom"];

/**
 * Budget, queue and data quality constraints can prevent a proposal from
 * taking effect. Only the applied status implies a decision change.
 */
const statuses = [
  "observed",
  "applied",
  "covered",
  "budget",
  "queue",
  "stale",
  "quality",
  "partial",
];

/**
 * Constrain intervention causes to the published campaign taxonomy.
 * Additional evidence is required to justify some causes after verification.
 */
const reasons = [
  "CORRELATED_ABUSE",
  "AUTOMATED_SERIES",
  "FORM_MIGRATION",
  "NETWORK_MIGRATION",
  "MAIL_GENERATOR",
  "RESERVE_ABUSE",
  "COORDINATED_SERIES",
  "MAIL_DOMAIN_WAVE",
];

/**
 * Constrain a proposal to the resource owned by the original action. A mail dispatch
 * cannot trigger another verification message and a signup cannot reserve funds.
 */
function validResource(action: unknown, proposal: JsonObject): boolean {
  switch (action) {
    case "auth.register":
      return proposal.resource === "registration";
    case "exchange.create":
      return proposal.resource === "order" || proposal.resource === "reserve";
    case "email.send":
      return proposal.resource === "mail" && proposal.proposed !== "verify_email";
    default:
      return false;
  }
}

/**
 * A linked mail wave can justify the initial challenge. After a successful code entry,
 * require independent confirmation of a campaign before escalating to review or a limit.
 */
function validStep(body: JsonObject, proposal: JsonObject): boolean {
  const wave = body.mail_wave;
  if (proposal.reason === "MAIL_DOMAIN_WAVE") {
    if (
      body.action !== "auth.register" ||
      !record(wave) ||
      (wave.status !== "linked" && wave.status !== "confirmed") ||
      proposal.proposed !== wave.proposed
    ) {
      return false;
    }
  }
  if (body.step === "initial") {
    return true;
  }
  if (
    body.step !== "after_email" ||
    body.action !== "auth.register" ||
    (proposal.proposed !== "review" && proposal.proposed !== "limit")
  ) {
    return false;
  }

  if (proposal.reason === "MAIL_DOMAIN_WAVE") {
    return record(wave) && wave.status === "confirmed";
  }
  return (
    proposal.reason === "COORDINATED_SERIES" &&
    Array.isArray(body.campaign_reasons) &&
    body.campaign_reasons.includes("REGISTRATION_CORROBORATED")
  );
}

/**
 * A protection record has exactly seven fields. Validate the time bound and number of
 * independent signal groups alongside the rule vocabulary before checking its effect.
 */
function validProposal(value: JsonObject): boolean {
  return (
    Object.keys(value).length === 7 &&
    typeof value.level === "string" &&
    levels.includes(value.level) &&
    typeof value.status === "string" &&
    statuses.includes(value.status) &&
    typeof value.reason === "string" &&
    reasons.includes(value.reason) &&
    typeof value.proposed === "string" &&
    ["verify_email", "review", "limit"].includes(value.proposed) &&
    typeof value.ttl_seconds === "number" &&
    Number.isInteger(value.ttl_seconds) &&
    value.ttl_seconds >= 1 &&
    value.ttl_seconds <= 3600 &&
    typeof value.signal_groups === "number" &&
    Number.isInteger(value.signal_groups) &&
    value.signal_groups >= 2 &&
    value.signal_groups <= 7
  );
}

/**
 * Reconcile the proposal with the operation and final decision. A shadow or observation
 * recommendation cannot be presented as an applied intervention.
 */
export function validProtection(body: JsonObject): boolean {
  if (body.intent_group !== undefined && !fingerprint(body.intent_group)) {
    return false;
  }
  const proposal = body.protection;
  if (proposal === undefined) {
    return true;
  }
  if (
    !record(proposal) ||
    !validProposal(proposal) ||
    !validResource(body.action, proposal) ||
    !validStep(body, proposal)
  ) {
    return false;
  }
  if (proposal.status !== "applied") {
    return true;
  }
  return (
    body.mode === "enforce" && proposal.level !== "observe" && proposal.proposed === body.decision
  );
}
