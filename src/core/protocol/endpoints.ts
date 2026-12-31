/**
 * Generated from the Shield OpenAPI contract by tools/sdk-contract.mjs.
 * Check the exact success status before accepting a command or report receipt.
 */
export const endpoints = Object.freeze({
  assess: { status: 200, family: "command" },
  "email/check": { status: 200, family: "command" },
  "ip/check": { status: 200, family: "command" },
  events: { status: 202, family: "command" },
  diagnostics: { status: 202, family: "diagnostics" },
  "mail/policy": { status: 200, family: "policy" },
  "mail/policy/ack": { status: 200, family: "policy" },
  "reports/catalog": { status: 200, family: "report" },
  "reports/summary": { status: 200, family: "report" },
  "reports/timeseries": { status: 200, family: "report" },
  "reports/breakdown": { status: 200, family: "report" },
  "reports/attempts": { status: 200, family: "report" },
  "reports/assessment": { status: 200, family: "report" },
  "reports/campaigns": { status: 200, family: "report" },
  "reports/campaign": { status: 200, family: "report" },
  "reports/registrations": { status: 200, family: "report" },
  "reports/mail": { status: 200, family: "report" },
  "reports/network": { status: 200, family: "report" },
  "reports/exchange": { status: 200, family: "report" },
  "reports/coverage": { status: 200, family: "report" },
  "reports/effectiveness": { status: 200, family: "report" },
  "reports/usage": { status: 200, family: "report" },
  "reports/changes": { status: 200, family: "report" },
  "reports/exports/create": { status: 200, family: "report" },
  "reports/exports/status": { status: 200, family: "report" },
  "reports/exports/download": { status: 200, family: "report" },
  "reports/exports/cancel": { status: 200, family: "report" },
} as const);

/**
 * Paths are relative to the versioned connection URL. Only operations present
 * in the protocol can be passed to the shared executor.
 */
export type ResourcePath = keyof typeof endpoints;
