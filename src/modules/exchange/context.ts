/**
 * Optional server observations for an exchange assessment. A visitor can
 * be screened before the site has a quote. If the unpaid-order count is the
 * only evidence, provide the measured value, including zero, or explicitly
 * mark it unavailable. Never send both claims together.
 */
export interface ExchangeContext {
  direction_ref?: string;
  recipient_ref?: string;
  operation_ref?: string;
  from?: string;
  to?: string;
  amount_band?: string;
  active_unpaid_count?: number;
  unpaid_unavailable?: boolean;
  reserve_percent?: number;
  pressure?: ReservePressure;
}

/**
 * Aggregate pressure over the site's reservation history. percent_minutes
 * records utilization accumulated over time and cannot exceed a full day at
 * peak_percent. A zero sample requires zero cancellation and expiry rates.
 * Keep provider incidents visible beside these measurements.
 */
export interface ReservePressure {
  percent_minutes: number;
  peak_percent: number;
  open_count: number;
  sample_size: number;
  minimum_history?: number;
  expired_percent: number;
  cancelled_percent: number;
  provider_incident: boolean;
  delay_percent?: number;
}
