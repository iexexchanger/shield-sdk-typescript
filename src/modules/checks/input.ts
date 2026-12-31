import type { AssessmentContext } from "./request-context.js";
import type { RegistrationContext } from "../registration/types.js";
import type { Network } from "../network/types.js";
import type { Mail } from "../mail/identity.js";
import type { ExchangeContext } from "../exchange/context.js";

export type { AssessmentContext, Actor, Behavior } from "./request-context.js";

/**
 * A network capable of identifying a request must contain the resolved IP or a
 * pseudonym. A category or country alone cannot serve as the client's identity.
 */
type NetworkIdentity = Network &
  ({ ip: string; ip_ref?: never; previous_ip_ref?: never } | { ip?: never; ip_ref: string });

/**
 * A standalone unpaid-order check needs the measured count or an explicit
 * statement that it is unavailable. An order reference alone identifies no visitor.
 */
type UnpaidOrderCheck = ExchangeContext &
  (
    | { active_unpaid_count: number; unpaid_unavailable?: false }
    | { active_unpaid_count?: never; unpaid_unavailable: true }
  );

/**
 * Complete input to checks.assess. Signups and orders accept email, IP
 * or both. An order may also provide just the measured unpaid count or
 * its explicit unavailability. Dispatch requires a recipient, and a
 * privilege request needs the original account and mailbox evidence.
 */
export type Assessment = AssessmentContext & { network?: Network } & (
    | ({
        action: "exchange.create";
        email?: Mail;
        exchange?: ExchangeContext;
        registration?: never;
      } & ({ exchange: UnpaidOrderCheck } | { email: Mail } | { network: NetworkIdentity }))
    | { action: "email.send"; email: Mail; exchange?: never; registration?: never }
    | {
        action: "auth.register";
        email: Mail;
        exchange?: never;
        registration?: RegistrationContext;
      }
    | {
        action: "auth.register";
        email?: never;
        network: NetworkIdentity;
        exchange?: never;
        registration?: Extract<RegistrationContext, { stage: "signup" }>;
      }
  );

/**
 * A site may send a raw IP explicitly or use its own local network measurements.
 * Do not mix an address with the pseudonym of a different observation.
 */
export type ScreenNetwork = string | NetworkIdentity;

/**
 * Input to checks.screen and checks.prepareScreen. A string is sent as
 * raw evidence. Use mail.features or network.extract to supply private
 * references instead. Omitting action selects registration. A signup can
 * start with only an IP, while a privilege check requires its mailbox.
 */
export type ScreenInput = Partial<AssessmentContext> &
  (
    | {
        action?: "auth.register";
        email: string | Mail;
        ip?: ScreenNetwork;
        registration?: RegistrationContext;
        exchange?: never;
      }
    | {
        action?: "auth.register";
        email?: never;
        ip: ScreenNetwork;
        registration?: Extract<RegistrationContext, { stage: "signup" }>;
        exchange?: never;
      }
    | {
        action: "email.send";
        email: string | Mail;
        ip?: ScreenNetwork;
        registration?: never;
        exchange?: never;
      }
    | ({
        action: "exchange.create";
        exchange?: ExchangeContext;
        registration?: never;
      } & ({ email: string | Mail; ip?: ScreenNetwork } | { email?: never; ip: ScreenNetwork }))
  );
