import type { Decision } from "../../../core/protocol/context.js";

/**
 * One signal considered by the policy comparison. Its evaluation status
 * explains why a rule could count or exclude the signal.
 */
export interface RuleEvaluation {
  /**
   * Stable code for the measurement evaluated by the rule. Match this
   * code against the counted and excluded lists on the parent trace.
   */
  readonly signal: string;

  /**
   * Evaluation state recorded by the rule engine. Its vocabulary is
   * specific to rule evaluation and may differ from a check status.
   */
  readonly status: string;
}

/**
 * Comparison of the baseline policy with a candidate. Neither value on
 * its own identifies the action the site should apply. The report's
 * top-level decision already accounts for the assigned evaluation group.
 */
export interface RuleTrace {
  /**
   * Group assigned to this policy comparison. A candidate can run in
   * shadow mode without affecting the site's decision.
   */
  readonly group: "control" | "pilot" | "shadow" | "live";

  /**
   * Recommendation of the reference policy for the supplied evidence.
   * Use it as the starting point when evaluating the candidate.
   */
  readonly baseline: Decision;

  /**
   * Result produced by the policy under evaluation. It may disagree
   * with the baseline without changing the effective decision.
   */
  readonly candidate: Decision;

  /**
   * Machine-readable code identifying the determining factor in the
   * comparison. Read it together with the recorded signal evaluations.
   */
  readonly determining: string;

  /**
   * Individual evaluations captured for this step. Their order is
   * preserved when the SDK returns the validated receipt.
   */
  readonly entries: readonly RuleEvaluation[];

  /**
   * Signal codes the rule included in its calculation. This list
   * allows an operator to explain which measurements contributed.
   */
  readonly counted: readonly string[];

  /**
   * Signal codes deliberately omitted from the calculation. Exclusion
   * can occur even when an underlying observation was available.
   */
  readonly excluded: readonly string[];
}

/**
 * A protective intervention proposed for a specific resource. Its status
 * describes whether it took effect. Never start another intervention merely
 * because a proposal was recorded.
 */
export interface AutomaticDecision {
  /**
   * Protection setting under which the proposal was evaluated. An
   * observation-only setting cannot apply a recommendation.
   */
  readonly level: "observe" | "gentle" | "standard" | "strict" | "adaptive" | "attack" | "custom";

  /**
   * Distinguish an intervention that took effect from an observation
   * or a proposal held back by budget, capacity or coverage.
   */
  readonly status:
    | "observed"
    | "applied"
    | "covered"
    | "budget"
    | "queue"
    | "stale"
    | "quality"
    | "partial";

  /**
   * Business resource affected by the proposal. An order and the
   * reservation backing it can have separate protection requirements.
   */
  readonly resource: "registration" | "order" | "reserve" | "mail";

  /**
   * Intervention selected by the protection rule. A proposal affects
   * the site only through the validated top-level decision.
   */
  readonly proposed: "verify_email" | "review" | "limit";

  /**
   * Campaign or coordinated activity behind this intervention. This
   * code identifies the rule's cause independently of localized text.
   */
  readonly reason:
    | "CORRELATED_ABUSE"
    | "AUTOMATED_SERIES"
    | "FORM_MIGRATION"
    | "NETWORK_MIGRATION"
    | "MAIL_GENERATOR"
    | "RESERVE_ABUSE"
    | "COORDINATED_SERIES"
    | "MAIL_DOMAIN_WAVE";

  /**
   * Lifetime of the protective measure in seconds. It cannot extend
   * the deadline for applying the surrounding assessment.
   */
  readonly ttl_seconds: number;

  /**
   * Number of independent evidence groups supporting the proposal.
   * Several correlated observations may belong to one group.
   */
  readonly signal_groups: number;
}
