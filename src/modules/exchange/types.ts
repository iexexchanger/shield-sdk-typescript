/**
 * Quote terms supplied by the server. Encode units as a positive decimal
 * integer string of up to 18 digits, and valid_until as Unix seconds.
 * Change the quote identifier when a rate or fee changes so a previous
 * decision cannot be applied to new financial terms.
 */
export interface ReserveTerms {
  project: string;
  operation: string;
  actor: string;
  quote: string;
  direction: string;
  recipient: string;
  units: string;
  valid_until: number;
}

/**
 * Database session owned by the application. inTransaction must describe
 * the connection used by scalar at the moment of each call. The SDK relies
 * on that boundary to commit queue entries, holds and business changes
 * together, while keeping remote requests outside the transaction.
 */
export interface LocalSQL {
  inTransaction: boolean;

  /**
   * Run one parameterized query on the caller's current connection. Return its scalar value
   * and propagate database failures so the enclosing transaction can roll back.
   */
  scalar(sql: string, parameters: (string | number)[]): Promise<string>;
}

/**
 * Outcome of a local check against the quote and the report. hold allows
 * the application to request a reservation in its transaction. quote keeps
 * funds available to other orders, wait defers the attempt and deny stops it.
 */
export type Admission = "hold" | "quote" | "wait" | "deny";
