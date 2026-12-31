import { parseMailbox, relayProviders, type Mailbox } from "./mailbox.js";

/**
 * Find four consecutive suffixes with the same family and domain inside a server-selected
 * window. Duplicates, aliases and arrival order cannot create a longer sequence.
 */
export function sequentialMailSuffixes(addresses: readonly string[]): boolean {
  const groups = new Map<string, Set<number>>();
  const invalid = new Error("invalid_mail_input");
  for (const address of addresses) {
    let parsed: Mailbox;
    try {
      parsed = parseMailbox(address, true, () => invalid);
    } catch (error) {
      if (error !== invalid) {
        throw error;
      }
      continue;
    }
    const { ascii, base } = parsed;
    if (relayProviders.has(ascii)) {
      continue;
    }
    const digits = base.match(/[0-9]+$/)?.[0];
    if (!digits || digits.length > 12) {
      continue;
    }
    const prefix = base.slice(0, -digits.length);
    if (Buffer.byteLength(prefix) < 3) {
      continue;
    }
    const id = ascii + "\0" + prefix;
    const values = groups.get(id) ?? new Set<number>();
    values.add(Number(digits));
    groups.set(id, values);
  }

  for (const values of groups.values()) {
    for (const n of values) {
      if (values.has(n + 1) && values.has(n + 2) && values.has(n + 3)) {
        return true;
      }
    }
  }
  return false;
}

/**
 * Replace a variable numeric or mixed segment with a marker, retaining
 * the surrounding characters for local series grouping. Some masks still
 * contain parts of the mailbox. Only the project-specific digest derived
 * by prepareMail belongs in the outgoing profile.
 */
export function variableMask(base: string): string | undefined {
  const shortRuns = /^(([a-z]{1,3}[0-9]{1,2}){2,6}|([0-9]{1,2}[a-z]{1,3}){2,6})$/;
  if (base.length >= 6 && base.length <= 12 && shortRuns.test(base)) {
    return "~" + base.replace(/[a-z]/g, "l").replace(/[0-9]/g, "d");
  }
  const mixed = /^([a-z]{3,16}[._-])([a-z0-9]{4,20})([._-][a-z]{2,16})$/.exec(base);
  if (mixed?.[1] && mixed[2] && mixed[3] && /[a-z]/.test(mixed[2]) && /[0-9]/.test(mixed[2])) {
    return mixed[1] + "#" + mixed[3];
  }
  const numeric = /^([a-z][a-z._-]{3,31})([0-9]{3,12})([a-z._-]{0,24})$/.exec(base);
  if (!numeric?.[1] || !numeric[2] || numeric[3] === undefined) {
    return undefined;
  }
  const letters = (numeric[1] + numeric[3]).replace(/[._-]/g, "");
  if (letters.length < 5 || (!numeric[3] && numeric[2].length < 5)) {
    return undefined;
  }
  return numeric[1] + "#" + numeric[3];
}
