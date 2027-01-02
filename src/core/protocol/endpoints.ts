/**
 * Generated from the Shield OpenAPI contract by tools/sdk-contract.mjs.
 * Check the exact success status before accepting a command or report receipt.
 */
export const endpoints = Object.freeze({
  assess: { status: 200, family: "command" },
  "email/check": { status: 200, family: "command" },
  "ip/check": { status: 200, family: "command" },
  "reports/usage": { status: 200, family: "report" },
  "assess/batch": { status: 200, family: "command" },
  "assess/async": { status: 202, family: "command" },
} as const);

/**
 * Paths are relative to the versioned connection URL. Only operations present
 * in the protocol can be passed to the shared executor.
 */
export type ResourcePath = keyof typeof endpoints;
