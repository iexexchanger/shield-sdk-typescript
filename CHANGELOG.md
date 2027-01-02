# Changelog

## 1.1.0 · Unreleased

- Add session and subject references, network classification, reputation and mandatory restrictions.
- Publish a generated signal catalog, an input map and offline request validation.

- Add synchronous and background batch checks with per-row validation, ordered receipts and idempotent retries.
- Stream large inputs into deterministic packets with the local `checks.batches` helper.
- Support domain restrictions per connection and separate domain and risk level results.

- Breaking change from the tagged SDKs. Consumers must choose their own thresholds and actions when switching to this branch.
- Expose daily and weekly quotas, usage, remaining checks and UTC reset times in project reports.
- Validate the usage interval and snapshot, including the exact balance when available.
- Reject inconsistent scores, observation states and unknown report fields.
- Support Shield contract 1.0 with optional labels, marks and risk settings.
- Return checks, applied thresholds and individual weights.
- Replace action-specific commands with independent input analysis.

## 1.0.3 · 2026-12-31

- Install [`@iexexchanger/shield`](https://www.npmjs.com/package/@iexexchanger/shield) and use the same name in imports. The client API is unchanged.
- To migrate an existing app, replace `@iexexchanger/shield-sdk-typescript` in its dependencies and imports.

## 1.0.2 · 2026-12-31

- Update the copyright year to 2027 in the MIT license and README.

## 1.0.1 · 2026-12-31

- Include Node.js types so standalone TypeScript projects can use network addresses and report downloads.
- Install the SDK directly from [npm](https://www.npmjs.com/package/@iexexchanger/shield-sdk-typescript).
- Try the offline signup example in the [installation guide](docs/installation.md).
- The SDK now ships with the [MIT license](LICENSE).

## 1.0.0 · 2026-12-31

[Download Shield SDK 1.0.0](https://github.com/iexexchanger/shield-sdk-typescript/releases/tag/v1.0.0)

- Check signups, orders, and email requests using an email address, an IP address, or both.
- See the decision, risk score, and reasons behind a check.
- Record what happened after a decision and follow the full history of an attempt.
- Review trends, compare results, and export reports.

[Get started](README.md) · [All 27 operations](docs/api.md)
