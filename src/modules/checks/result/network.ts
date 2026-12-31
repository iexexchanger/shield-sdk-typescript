import type { Confidence } from "../../../core/protocol/context.js";

/**
 * One point-in-time observation by a network source. The result exposes
 * the source's category and state without disclosing client addresses.
 */
export interface NetworkEvidence {
  /**
   * Identifier of the directory or provider responsible for this
   * observation. Separate sources can disagree about the same network.
   */
  readonly source: string;

  /**
   * Network characteristic the source examined. Read the status
   * before treating the category as a confirmed property.
   */
  readonly category: string;

  /**
   * Timestamp of the underlying observation. Cached data can be
   * older than the assessment that included it.
   */
  readonly observed_at: string;

  /**
   * Distinguish a completed negative check from a missing observation
   * or an unavailable source when reconciling coverage.
   */
  readonly status: "missing" | "unavailable" | "detected" | "not_detected";

  /**
   * Provider revision used when classifying this connection. Keep
   * it with the observation when comparing directory refreshes.
   */
  readonly source_version?: string;

  /**
   * Quality of this source's evidence. It can differ from the
   * assessment-wide confidence when other signals are available.
   */
  readonly confidence?: Confidence;
}

/**
 * Provider classification under one directory revision. Only a confirmed
 * match identifies the network provider. The mail provider, when present,
 * describes the recipient infrastructure separately.
 */
export interface InfrastructureEvidence {
  /**
   * Registry version used for provider classification. Rule and
   * provider identifiers are interpreted under this revision.
   */
  readonly revision: string;

  /**
   * Outcome of the provider lookup. An unlisted network and a failed
   * directory lookup require different follow-up by an operator.
   */
  readonly status: "matched" | "unknown" | "unavailable" | "unlisted" | "conflict";

  /**
   * Opaque network provider identifier supplied on a confirmed match.
   * It cannot be used to recover the original visitor address.
   */
  readonly network?: string;

  /**
   * Mail infrastructure identifier when the registry recognizes
   * the provider serving the recipient domain.
   */
  readonly mail?: string;

  /**
   * Identifiers of registry rules associated with this classification.
   * The underlying provider records remain with the service.
   */
  readonly rules?: readonly string[];

  /**
   * Whether the infrastructure was classified as disposable. A positive
   * classification alone does not establish public access to the inbox.
   */
  readonly disposable?: boolean;

  /**
   * Technical-domain classification from the registry. An omitted flag
   * means the response supplied no classification for this attribute.
   */
  readonly technical?: boolean;

  /**
   * Indicates a wildcard classification for the mail infrastructure.
   * The flag alone cannot prove that a particular mailbox accepts mail.
   */
  readonly wildcard?: boolean;

  /**
   * Registry indication that the infrastructure merits scrutiny.
   * Use the overall policy decision to determine the site's next step.
   */
  readonly suspect?: boolean;
}
