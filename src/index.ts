/// <reference types="node" preserve="true" />

/**
 * The root publishes one factory and a typed error for failed operations.
 * Import the remaining names as types so application code stays independent
 * of feature implementations and transport details.
 */
export { Shield, type LocalShield } from "./shield.js";
export { ShieldError } from "./error.js";
export type {
  Action,
  Decision,
  Language,
  LocalizedResponse,
  Mode,
  Confidence,
} from "./core/protocol/context.js";
export type * from "./modules/checks/input.js";
export type * from "./modules/checks/report.js";
export type * from "./modules/mail/identity.js";
export type * from "./modules/mail/observations.js";
export type * from "./modules/exchange/context.js";
export type * from "./core/configuration/options.js";
export type * from "./modules/events/types.js";
export type * from "./modules/exchange/types.js";
export type * from "./modules/mail/types.js";
export type * from "./modules/network/types.js";
export type * from "./modules/registration/types.js";
export type * from "./modules/reports/types.js";
export type * from "./modules/webhooks/types.js";

export type { ActionProfile } from "./modules/integration/profiles.js";
export type { RiskBand, AssessmentStatus } from "./modules/checks/risk-bands.js";
export type { SiteDiagnostics } from "./modules/diagnostics/snapshot.js";
export type { CheckEstimate, IntegrationJournal } from "./modules/integration/journal.js";
export type { EventSender } from "./modules/integration/outbox.js";
export type { RouteCode } from "./core/protocol/routes.js";
export type { ReserveIntent } from "./modules/exchange/reserve-intent.js";
export type { MailPermit } from "./modules/mail/mail-permit.js";
export type { PrivilegePolicy } from "./modules/registration/privilege-policy.js";
export type { RegistrationSession } from "./modules/registration/session.js";
export type { RegistrationAdapter } from "./modules/registration/adapter.js";
export type {
  PageMethod,
  PeriodQuery,
  ReportDimension,
  ReportMethod,
  ReportName,
  ReportQuery,
  SummaryQuery,
} from "./modules/reports/query.js";
