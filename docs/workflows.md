# Using reports

Send any nonempty combination of email, network and behavior with `checks.assess`. The convenience method `checks.screen` also accepts raw email and IP strings when the project permits them. `Shield.local()` provides local feature extraction. You may add one label and up to twelve distinct marks. Use short identifiers without personal data.

## Scoring

Settings resolve in order from the request, the label rule, the project, the administrator and finally the system. Request thresholds replace the detailed scale with one to six inclusive lower bounds, starting at R1. They must increase strictly from 1 to 100. Defaults are 10, 30, 45, 60, 70 and 85. A weight overrides one signal only. Zero keeps the observation visible. Correlated findings can have zero points. Use the returned `risk_score` and `risk_band`. The sum of the effective points is capped at 100.

Check assessment_status before using a score. A partial report lists missing or unavailable observations. A not_assessed report has null score, band and breakdown. checks includes each condition, measurement when available, source, status, reason, message and points. The effective thresholds and provenance are included in the report.

## Retries and usage

Persist an idempotency key before sending when a retry might cross processes. Reuse the same key and body until the outcome is known. HTTP 409 means the stored receipt conflicts with this request. Never treat a transport error as a zero score. Use a separate reports:usage credential to read consumption for the UTC interval [from, to). Send only `from` and `to` as RFC 3339 timestamps with an explicit offset. The interval must be positive and at most 90 days. A null `balance.available` means that the credential cannot see the remaining quota. The usage counters describe the interval and the balance describes the package at snapshot time.

Project reports may include `balance.daily` and `balance.weekly` together. Each contains `quota`, `used`, `available` and `resets_at`. A zero quota means no separate cap and gives a null period balance. A positive package balance can coincide with zero checks left today. Counters reset at midnight UTC, daily or on Mondays. A repeated request returns the original snapshot. Use a fresh idempotency key to read current usage.

## Batches and large imports

Each row takes the same input as `assess`. Set the connection's `SHIELD_DOMAIN` when a project requires a specific site domain. This is separate from the mailbox domain. The client supplies it on every row.

`batches` reads an iterable lazily and makes no requests. Use a unique, non-personal import ID of 1–52 ASCII letters, digits, underscores or hyphens, starting with a letter or digit. Keep the ID, source order, contents and packet size stable across retries. The third argument sets the packet size, from 1 to 32 rows, default 8. The encoded request must fit in 64 KiB including all domains. Choose a smaller size before starting an import with large rows.

```ts
for await (const {items, key} of shield.checks.batches(rows, "customers_20270102")) {
  const reports = await shield.checks.batch(items, key);
  // Save the ordered reports and checkpoint before reading the next packet.
}
```

`batch` returns reports in input order. Each new successful row uses one check. The packet is validated before processing, but a later quota or network error can leave some rows complete. Retry the exact same packet and key to recover their reports and finish pending rows. Changing a committed packet under the same key causes HTTP 409.

For background processing call `submitBatch` with the same arguments as `batch`. HTTP 202 confirms the first row and returns a job ID and count. The server tries the remaining rows in memory for up to 30 seconds. Keep a recoverable copy of the packet on your server until `batch` returns all reports. Calling `batch` also processes outstanding rows after a restart. Do not treat a job ID as a completed report.
