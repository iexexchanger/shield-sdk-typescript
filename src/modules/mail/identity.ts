/**
 * Supply either the address or its domain with derived references. Private and raw
 * identities are mutually exclusive, and versioned families require a matching version.
 */
type MailboxIdentity = (
  | {
      address: string;
      domain?: never;
      address_ref?: never;
      generated_name_signal?: never;
      name_pattern?: never;
      family_v2_ref?: never;
      family_version?: never;
    }
  | ({
      domain: string;
      address_ref: string;
      name_pattern?: string;
      generated_name_signal?: "low" | "high" | "unknown";
      address?: never;
    } & (
      | { family_v2_ref?: never; family_version?: never }
      | { family_v2_ref: string; family_version: "family-v2" }
    ))
) & { spelling_confirmed?: boolean };

/**
 * Ownership and rotation belong to business assessments. A previous reference
 * must accompany the current private reference, never a raw mailbox.
 */
export type Mail = MailboxIdentity & { verified?: boolean } & (
    | { previous_address_ref?: never }
    | { address_ref: string; previous_address_ref: string }
  );

/**
 * Inspect a recipient or its domain without asserting ownership or linking
 * different reference generations. The inspection endpoint rejects both fields
 * even when the ownership flag is explicitly false.
 */
export type MailInspectionInput = (
  | MailboxIdentity
  | {
      domain: string;
      address?: never;
      address_ref?: never;
      name_pattern?: never;
      family_v2_ref?: never;
      family_version?: never;
      generated_name_signal?: "low" | "high" | "unknown";
      spelling_confirmed?: boolean;
    }
) & { verified?: never; previous_address_ref?: never };
