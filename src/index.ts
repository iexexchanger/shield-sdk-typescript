/// <reference types="node" preserve="true" />

export { Shield } from "./shield.js";
export { ShieldError } from "./error.js";
export type { Config } from "./core/configuration/options.js";
export { signalCatalog } from "./modules/checks/catalog.js";
export { riskBand, isAssessmentInput } from "./modules/checks/api.js";
export type {
  Input,
  Email,
  Network,
  NetworkResult,
  Enforcement,
  Context,
  Metadata,
  ScreenInput,
  Report,
  Check,
  Thresholds,
  RiskBand,
  RiskLevel,
  RiskLevelType,
  RiskSettings,
} from "./modules/checks/api.js";
export type { UsagePeriod, UsageQuery, UsageSnapshot } from "./modules/reports/api.js";
