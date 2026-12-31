import { randomBytes } from "node:crypto";
import type { Assessment, ScreenInput, ScreenNetwork } from "./input.js";
import type { Language } from "../../core/protocol/context.js";
import type { Mail } from "../mail/identity.js";
import { parseMailbox } from "../mail/mailbox.js";
import { captureInput, acceptsDocument } from "../../core/protocol/input.js";
import { record } from "../../core/validation/values.js";
import { validAssessment } from "./validation.js";

/**
 * Parse raw strings using the same mailbox grammar as private derivation. A private
 * submission must already have a domain and reference. Never derive one silently or
 * convert private input back to raw data after an authorization error.
 */
function mailbox(value: string | Mail): Mail {
  const email = typeof value === "string" ? { address: value } : value;
  if (!record(email)) {
    throw new TypeError();
  }
  if ("address" in email) {
    if ("domain" in email || "address_ref" in email) {
      throw new TypeError();
    }
    parseMailbox(email.address, true, (message) => new TypeError(message));
  } else if (!email.domain || !email.address_ref) {
    throw new TypeError();
  }
  return email;
}

/**
 * Accept a single server-resolved IP or a local pseudonym. A forwarded header, CIDR
 * or interface-qualified IPv6 address is not a routable address supplied by the site.
 */
function networkInput(value: ScreenNetwork): Exclude<ScreenNetwork, string> {
  const network = typeof value === "string" ? { ip: value } : value;
  if (!record(network)) {
    throw new TypeError();
  }
  if (!("ip" in network) && !network.ip_ref) {
    throw new TypeError();
  }
  return network;
}

/**
 * Expand a visitor signal into a business command. The initial attempt
 * supplies the default flow and guest session reference. Explicit identifiers
 * and occurrence times survive unchanged. Reject fields belonging to another
 * action before the caller can persist an unusable combination.
 */
function assessment(input: ScreenInput): Assessment {
  if (
    !record(input) ||
    "network" in input ||
    "domain" in input ||
    "policy_version" in input ||
    "language" in input
  ) {
    throw new TypeError();
  }
  const { email, ip, action = "auth.register", exchange, registration, ...context } = input;
  const network = ip === undefined ? undefined : networkInput(ip);
  const attempt =
    context.attempt_id === undefined ? randomBytes(16).toString("hex") : context.attempt_id;
  const base = {
    ...context,
    attempt_id: attempt,
    flow_id: context.flow_id === undefined ? attempt : context.flow_id,
    occurred_at: context.occurred_at === undefined ? new Date().toISOString() : context.occurred_at,
    channel: context.channel === undefined ? ("api" as const) : context.channel,
    actor:
      context.actor === undefined
        ? { type: "guest" as const, session_ref: attempt }
        : context.actor,
    ...(network ? { network } : {}),
  };
  if (!base.actor?.type) {
    throw new TypeError();
  }
  if (action === "exchange.create") {
    if (registration !== undefined) {
      throw new TypeError();
    }
    const order = exchange === undefined ? {} : { exchange };
    if (email !== undefined) {
      return { ...base, action, ...order, email: mailbox(email) };
    }
    if (!network) {
      throw new TypeError();
    }
    return { ...base, action, ...order, network };
  }
  if (exchange !== undefined) {
    throw new TypeError();
  }
  if (action === "email.send") {
    if (registration !== undefined || email === undefined) {
      throw new TypeError();
    }
    return { ...base, action, email: mailbox(email) };
  }
  if (action !== "auth.register") {
    throw new TypeError();
  }
  if (email === undefined) {
    if (!network || (registration !== undefined && registration.stage !== "signup")) {
      throw new TypeError();
    }
    return {
      ...base,
      action,
      network,
      ...(registration === undefined ? {} : { registration }),
    };
  }
  return {
    ...base,
    action,
    email: mailbox(email),
    ...(registration === undefined ? {} : { registration }),
  };
}

/**
 * Own the nested context before validating it, so a later mutation of the input cannot
 * change an already prepared operation. The connected sender performs the
 * final schema check on the exact bytes it will submit to the service.
 */
export function assembleScreen(input: ScreenInput, language: Language): Assessment {
  return captureInput(language, () => assessment(structuredClone(input)));
}

/**
 * Check a prepared command against the wire schema locally so an invalid
 * record never reaches the durable queue. A connected assessment applies
 * the same schema after attaching its project domain and policy revision.
 */
export function prepareScreen(input: ScreenInput, language: Language): Assessment {
  const prepared = assembleScreen(input, language);
  return captureInput(language, () => {
    if (!acceptsDocument(prepared, validAssessment)) {
      throw new TypeError();
    }
    return prepared;
  });
}
