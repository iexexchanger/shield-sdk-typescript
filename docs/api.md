# Shield API 1.0.0 · TypeScript operations

[Connect](../README.md) · [Integration guide](workflows.md) · [Examples](../examples/README.md)

Each call uses POST relative to the private connection URL. The SDK supplies the path and headers.
Use a separate reporting credential. When a row lists several scopes, one applicable scope is required.
Each check returns a risk report. The site decides how to use the findings.

## Checks

| Client call | Route | HTTP | Scope |
| --- | --- | --- | --- |
| `await shield.checks.assess(form, key)` | `/v1/assess` | 200 | `assess` |
| `await shield.checks.email(emailFeatures, key)` | `/v1/email/check` | 200 | `email` |
| `await shield.checks.ip(ip, key)` | `/v1/ip/check` | 200 | `ip` |
| `await shield.checks.batch(items, key)` | `/v1/assess/batch` | 200 | `assess` |
| `await shield.checks.submitBatch(items, key)` | `/v1/assess/async` | 202 | `assess` |

## Reports

| Client call | Route | HTTP | Scope |
| --- | --- | --- | --- |
| `await shield.reports.usage(query, key)` | `/v1/reports/usage` | 200 | `reports:usage` |

## Assessment input map

Include at least one observation. Omit unused fields and send JSON booleans and integers as native values.

| Field | Accepted values | Purpose |
| --- | --- | --- |
| email | address **or** domain with optional address_ref and generated_name_signal (high, low, unknown) | Mail observations |
| network | ip **or** ip_ref, optionally session_ref | Only a real IP enables local range lookup |
| behavior | automated (boolean), previous_attempts (0–1000000), session_age_seconds (0–31536000), form_duration_ms (0–86400000) | Provide only observed fields |
| subject_ref | Stable project pseudonym | Unique subject in a time window |
| label | Configured label key | Select a saved rule |
| marks | 1–12 distinct tags | Additional context |
| risk_settings | thresholds, band_names, levels, weights | One check, subject to plan permissions |

Use 64 lowercase hexadecimal characters for each reference. Derive project-specific references on your server. Never send a live session cookie, password or access token as a reference.
Keep check_set, block_on, time_windows and email_domains in project or label settings. A request cannot override these restrictions.

## System signal defaults

Weights use lowercase keys. The report provides the effective settings for the assessment. A threshold is the minimum observed value, which may be a count or a score.

| Weight key | Minimum | Points |
| --- | ---: | ---: |
| tor | 1 | 20 |
| proxy | 1 | 20 |
| vpn | 1 | 20 |
| hosting | 1 | 20 |
| domain_no_mail | 1 | 75 |
| disposable_email | 1 | 35 |
| generated_email | 1 | 20 |
| technical_mail | 1 | 30 |
| wildcard_mail | 1 | 30 |
| suspect_mail | 1 | 20 |
| phishing_domain | 1 | 50 |
| mail_domain_typo | 1 | 10 |
| vpn_abuse_history | 70 | 35 |
| rapid_ip_rotation | 4 | 25 |
| rapid_asn_rotation | 3 | 35 |
| session_network_change | 1 | 10 |
| network_abuse_spike | 5 | 35 |
| ip_reputation | 70 | 55 |
| subnet_reputation | 75 | 25 |
| network_automation | 8 | 30 |
| trusted_network_history | 5 | 0 |
| network_residential | 1 | 0 |
| network_mobile | 1 | 0 |
| network_corporate | 1 | 0 |
| network_commercial_vpn | 1 | 0 |
| network_free_vpn | 1 | 0 |
| network_corporate_vpn | 1 | 0 |
| network_public_proxy | 1 | 0 |
| network_residential_proxy | 1 | 0 |
| network_datacenter | 1 | 0 |
| network_cloud | 1 | 0 |
| network_privacy_relay | 1 | 0 |
| domain_denied | 1 | 100 |
| domain_not_allowed | 1 | 95 |
| behavior_anomaly | 3 | 45 |
| automation | 1 | 20 |
| email_burst | 3 | 45 |
| ip_burst | 20 | 30 |
| ip_distinct_mail | 8 | 45 |
| mail_distinct_ip | 5 | 45 |

Generated from the Shield OpenAPI contract and the interactive SDK examples.
