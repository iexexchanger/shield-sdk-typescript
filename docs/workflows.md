# Using reports

Send any nonempty combination of email, network and behavior with `checks.assess`. The convenience method `checks.screen` also accepts raw email and IP strings when the project permits them. `Shield.local()` provides local feature extraction. You may add one label and up to twelve distinct marks. Use short identifiers without personal data.

## Scoring

Settings resolve in order from the request, the label rule, the project, the administrator and finally the system. Request thresholds replace the detailed scale with one to six inclusive lower bounds, starting at R1. They must increase strictly from 1 to 100. Defaults are 10, 30, 45, 60, 70 and 85. A weight overrides one signal only. Zero keeps the observation visible. Correlated findings can have zero points. Use the returned `risk_score` and `risk_band`. The sum of the effective points is capped at 100.

Check assessment_status before using a score. A partial report lists missing or unavailable observations. A not_assessed report has null score, band and breakdown. checks includes each condition, measurement when available, source, status, reason, message and points. The effective thresholds and provenance are included in the report.

## Retries and usage

Persist an idempotency key before sending when a retry might cross processes. Reuse the same key and body until the outcome is known. HTTP 409 means the stored receipt conflicts with this request. Never treat a transport error as a zero score. Use a separate reports:usage credential to read consumption for the UTC interval [from, to). Send only `from` and `to` as RFC 3339 timestamps with an explicit offset. The interval must be positive and at most 90 days. A null `balance.available` means that the credential cannot see the remaining quota. The usage counters describe the interval and the balance describes the package at snapshot time.

Project reports may include `balance.daily` and `balance.weekly` together. Each contains `quota`, `used`, `available` and `resets_at`. A zero quota means no separate cap and gives a null period balance. A positive package balance can coincide with zero checks left today. Counters reset at midnight UTC, daily or on Mondays. A repeated request returns the original snapshot. Use a fresh idempotency key to read current usage.
