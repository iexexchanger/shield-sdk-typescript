import type { Report } from "./report.js";
import { instant, record, validText } from "../../core/validation/values.js";
import { validDecision } from "../../core/validation/vocabulary.js";

/**
 * Recheck a validated assessment at the point where the application commits the operation.
 * A shadow observation leaves local admission rules in charge. An enforced decision needs
 * an explicit allow. Expired results cannot be used in either mode.
 */
export function permits(report: Report, now: Date = new Date()): boolean {
  return (
    validDecision(report.decision) &&
    now.getTime() < instant(report.expires_at) &&
    (report.mode === "shadow" || (report.mode === "enforce" && report.decision === "allow"))
  );
}

/**
 * A model may return a probability or an explicit abstention, never both. The active
 * decision remains independent from a shadow prediction and its baseline rule result.
 * A canary can participate only when the project itself is enforcing its policy.
 */
export function validModelEvidence(body: Record<string, unknown>): boolean {
  const { model, model_abstention: abstention } = body;
  if (abstention !== undefined) {
    return (
      model === undefined &&
      (abstention === "required_input" ||
        abstention === "missing_inputs" ||
        abstention === "new_channel")
    );
  }
  if (model === undefined) {
    return true;
  }
  return (
    record(model) &&
    validText(model.version) &&
    (model.mode === "shadow" || model.mode === "canary") &&
    typeof model.applied === "boolean" &&
    (!model.applied || (model.mode === "canary" && body.mode === "enforce")) &&
    typeof model.probability === "number" &&
    model.probability >= 0 &&
    model.probability <= 1 &&
    (model.rule_decision === undefined || validDecision(model.rule_decision))
  );
}

/**
 * Only a limit carries a retry interval. A recommendation to verify email while already
 * authorizing mail dispatch would re-enter the same workflow indefinitely.
 */
export function validActionDecision(body: Record<string, unknown>): boolean {
  const { action, decision, retry_after_seconds: interval } = body;
  if (!validDecision(decision)) {
    return false;
  }
  if (action === "email.send" && decision === "verify_email") {
    return false;
  }
  if (decision !== "limit") {
    return interval === undefined;
  }
  return typeof interval === "number" && Number.isSafeInteger(interval) && interval > 0;
}
