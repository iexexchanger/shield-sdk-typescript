import { instant, record } from "../../core/validation/values.js";
import { validConfidence, validList } from "../../core/validation/vocabulary.js";

/**
 * Public observations identify the provider and the measurement time.
 * Exclude raw peer addresses and private provider metadata.
 */
const observationFields = new Set([
  "source",
  "category",
  "observed_at",
  "status",
  "source_version",
  "confidence",
]);

/**
 * A provider may be offline even when the site observed an IP. Keep
 * unavailable observations distinct from completed negative checks.
 */
const observationStates = new Set(["missing", "unavailable", "detected", "not_detected"]);

/**
 * Confine each observation to the public network evidence schema. An extra property can
 * expose raw infrastructure data even when all required fields look correct.
 */
function validObservation(value: unknown): boolean {
  if (!record(value) || Object.keys(value).some((name) => !observationFields.has(name))) {
    return false;
  }

  return (
    typeof value.source === "string" &&
    typeof value.category === "string" &&
    typeof value.status === "string" &&
    observationStates.has(value.status) &&
    Number.isFinite(instant(value.observed_at)) &&
    (value.source_version === undefined || typeof value.source_version === "string") &&
    (value.confidence === undefined || validConfidence(value.confidence))
  );
}

/**
 * A provider match and a list of network observations may arrive independently. Neither
 * section can compensate for invalid data in the other or establish a missing observation.
 */
export function validNetworkEvidence(body: Record<string, unknown>): boolean {
  return (
    validInfrastructure(body.infrastructure) &&
    (body.network_evidence === undefined || validList(body.network_evidence, validObservation))
  );
}

/**
 * Allow only the published provider references and classification flags.
 * Internal matching data has no representation in this response.
 */
const infrastructureKeys = new Set([
  "revision",
  "status",
  "network",
  "mail",
  "rules",
  "disposable",
  "technical",
  "wildcard",
  "suspect",
]);

/**
 * Only a confirmed match may identify a network provider. Unknown and
 * conflicting results remain distinct for downstream diagnostics.
 */
const providerStates = new Set(["matched", "unknown", "unlisted", "conflict", "unavailable"]);

/**
 * Validate the opaque provider code before attaching it to diagnostics. A name, host or
 * unbounded label is not a substitute for the assigned identifier.
 */
function providerID(value: unknown): boolean {
  return typeof value === "string" && /^[a-z][a-z0-9_-]{0,47}$/.test(value);
}

/**
 * Validate the infrastructure evidence allowed in a decision. Raw client values and
 * original network addresses do not belong in this section.
 */
function validInfrastructure(item: unknown): boolean {
  if (item === undefined) {
    return true;
  }
  if (
    !record(item) ||
    Object.keys(item).some((key) => !infrastructureKeys.has(key)) ||
    typeof item.revision !== "string" ||
    !/^[A-Za-z0-9_-]{1,64}$/.test(item.revision) ||
    typeof item.status !== "string" ||
    !providerStates.has(item.status) ||
    (item.status === "matched") !== Object.hasOwn(item, "network")
  ) {
    return false;
  }
  for (const key of ["mail", "network"]) {
    if (key in item && !providerID(item[key])) {
      return false;
    }
  }
  for (const key of ["technical", "wildcard", "suspect", "disposable"]) {
    if (key in item && typeof item[key] !== "boolean") {
      return false;
    }
  }
  const rules = item.rules;
  return (
    rules === undefined ||
    (Array.isArray(rules) &&
      rules.length <= 128 &&
      validList(rules, providerID) &&
      new Set(rules).size === rules.length)
  );
}
