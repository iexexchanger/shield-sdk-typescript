import { validID, record } from "../../core/validation/values.js";
import { flag, integer, matches } from "../../core/validation/schema.js";

/**
 * Reservation pressure aggregates use fixed bounds for one day. Distinguish
 * the minimum required history from the number of available observations.
 */
const percent = integer(0, 100);

/**
 * A full day at 100 percent utilization contributes 144,000 percentage
 * minutes. The observed peak below provides a tighter bound for each sample.
 */
const percentMinutes = integer(0, 144000);

/**
 * Apply the published observation ceiling to both the number of open
 * orders and the population used to measure reservation pressure.
 */
const sampleCount = integer(0, 1000000);

/**
 * A site may require additional history before applying a rate. Five
 * observations are the smallest configurable sample for this setting.
 */
const minimumHistory = integer(5, 1000000);

/**
 * Delays can exceed the expected duration. The protocol permits up to
 * ten times the reference duration in this field.
 */
const delay = integer(0, 1000);

/**
 * Validate reservation pressure as a single coherent aggregate. Avoid combining an
 * incomplete history with data from another measurement interval.
 */
function validPressure(value: unknown): boolean {
  if (!record(value)) {
    return false;
  }
  if (
    typeof value.provider_incident !== "boolean" ||
    !percentMinutes(value.percent_minutes) ||
    !percent(value.peak_percent) ||
    !sampleCount(value.open_count) ||
    !sampleCount(value.sample_size) ||
    !percent(value.expired_percent) ||
    !percent(value.cancelled_percent) ||
    (value.delay_percent !== undefined && !delay(value.delay_percent))
  ) {
    return false;
  }

  const negative = value.expired_percent + value.cancelled_percent;
  let fields = value.delay_percent === undefined ? 7 : 8;
  if (value.minimum_history !== undefined) {
    if (!minimumHistory(value.minimum_history)) {
      return false;
    }
    fields++;
  }
  return (
    Object.keys(value).length === fields &&
    negative <= 100 &&
    (value.sample_size > 0 || negative === 0) &&
    value.percent_minutes <= 1440 * value.peak_percent
  );
}

/**
 * An operation reference identifies the order, while the counter records
 * a separate measurement. Never claim both an observed and an unavailable count.
 */
const orderFields = {
  direction_ref: validID,
  operation_ref: validID,
  from: validID,
  to: validID,
  amount_band: validID,
  recipient_ref: validID,
  active_unpaid_count: integer(),
  unpaid_unavailable: flag,
  reserve_percent: percent,
  pressure: validPressure,
};

/**
 * Reject unnecessary transaction details before local persistence or submission.
 * An explicitly empty context is allowed when the visitor is already known.
 */
export function validOrder(value: unknown): boolean {
  return (
    matches(value, orderFields) &&
    !(value.unpaid_unavailable === true && "active_unpaid_count" in value)
  );
}
