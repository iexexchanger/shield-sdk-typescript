import type { Decision } from "../../../core/protocol/context.js";
import type { InfrastructureEvidence, NetworkEvidence } from "./network.js";
import type { AutomaticDecision, RuleTrace } from "./rules.js";

/**
 * One model evaluation made alongside the rules. Compare the prediction
 * with the rule decision and the applied flag when evaluating performance.
 * A probability alone cannot authorize or reject an application action.
 */
export interface ModelPrediction {
  /**
   * Model revision that produced this probability. Retain it alongside
   * the policy revision for comparisons across deployments.
   */
  readonly version: string;

  /**
   * Deployment mode of the model. A shadow prediction may be recorded
   * even when the project's overall policy is enforced.
   */
  readonly mode: "shadow" | "canary";

  /**
   * Model output between zero and one. Its scale is distinct from
   * the integer risk score and the evidence confidence label.
   */
  readonly probability: number;

  /**
   * Whether the service applied the prediction in this evaluation.
   * Reading the prediction alone cannot establish that it was used.
   */
  readonly applied: boolean;

  /**
   * Recommendation from the rules before model participation, when
   * provided to support comparison with the effective decision.
   */
  readonly rule_decision?: Decision;
}

/**
 * A model may make a prediction, explicitly abstain, or supply no evidence.
 * The service never returns a probability together with an abstention.
 */
type ModelEvidence =
  | {
      /**
       * Prediction captured for this step. Missing model data does not
       * establish a probability of zero or a successful prediction.
       */
      readonly model?: ModelPrediction;

      /**
       * An abstention would contradict a supplied prediction. Leave the
       * field absent when the model returned a probability.
       */
      readonly model_abstention?: never;
    }
  | {
      /**
       * An abstaining model supplied no prediction. The rule decision
       * remains available through the surrounding report.
       */
      readonly model?: never;

      /**
       * Cause of the missing prediction, such as a new channel for
       * which the model lacks the required evidence.
       */
      readonly model_abstention: "required_input" | "missing_inputs" | "new_channel";
    };

/**
 * Supporting evidence associated with this assessment. Every section is
 * optional. Consumers can inspect a campaign, network observation or rule
 * comparison without treating its presence as a policy instruction.
 */
export type ReportEvidence = ModelEvidence & {
  /**
   * Separate observations for the network sources consulted. Retain
   * disagreements so they remain visible when reviewing attribution.
   */
  readonly network_evidence?: readonly NetworkEvidence[];

  /**
   * Registry classification of the network and optional mail provider.
   * Raw peer addresses remain outside this classification.
   */
  readonly infrastructure?: InfrastructureEvidence;

  /**
   * Indicates conflicting Tor observations. A conflict calls for
   * review of the sources before interpreting either as conclusive.
   */
  readonly tor_conflict?: boolean;

  /**
   * Identifier for retrieving the related campaign report. It may
   * link multiple attempts and cannot identify an individual receipt.
   */
  readonly campaign_id?: string;

  /**
   * Machine-readable reasons linking this attempt to a campaign.
   * They explain correlation separately from the final policy reasons.
   */
  readonly campaign_reasons?: readonly string[];

  /**
   * Localized explanations for the campaign association. Use the
   * stable campaign reason codes to group records across locales.
   */
  readonly campaign_messages?: readonly string[];

  /**
   * Whether the service returned only part of the campaign evidence.
   * A shortened result cannot establish that other links are absent.
   */
  readonly campaign_truncated?: boolean;

  /**
   * Opaque grouping digest for related operations. Keep it separate
   * from the submitted operation key used for idempotent retries.
   */
  readonly intent_group?: string;

  /**
   * Baseline and candidate evaluations for a policy comparison.
   * The top-level decision identifies the effective recommendation.
   */
  readonly rule_trace?: RuleTrace;

  /**
   * Automatic measure considered for the resource. A proposal that
   * was held back remains visible for diagnostics.
   */
  readonly protection?: AutomaticDecision;
};
