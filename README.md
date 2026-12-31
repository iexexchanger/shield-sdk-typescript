# iEX Shield for TypeScript

Shield helps protect your site from fake signups, spam orders, and email abuse.

The SDK lets your server check a request before it creates an account, accepts an order, or sends an email. Shield returns a decision and explains which signals affected it.

## Install

```sh
npm install @iexexchanger/shield-sdk-typescript
```

[Requirements](docs/installation.md) · [Examples](examples/README.md) · [API reference](docs/api.md)

## Connect

Copy the private URL, API key, policy version, and mode from your Shield dashboard. Keep the key and URL on your server.

```ts
import { Shield } from "@iexexchanger/shield-sdk-typescript";

const shield = Shield.connect({
  apiKey: "YOUR_API_KEY",
  baseUrl: "https://api.iexexchanger.com/s/YOUR_PRIVATE_ROUTE",
  policyVersion: 1,
  mode: "enforce",
});
```

## Check a signup

Use the email address, the visitor's IP address, or both. Read the IP from a trusted server source. Omit any value you don't have.

```ts
const signup = await shield.checks.screen({ email, ip: visitorIp });
const canRegister = shield.checks.permits(signup);
```

## Protect verification emails

Run this check before sending a code to help prevent repeated requests from flooding someone's inbox.

```ts
const mail = await shield.checks.screen({ action: "email.send", email });
const canSend = shield.checks.permits(mail);
```

In `enforce` mode, proceed only when the check permits it. In `shadow` mode, Shield records its recommendation while your existing rules decide. If the check fails, pause the action and [handle the error](docs/workflows.md#recover-a-failed-request).

[Integration guide](docs/workflows.md) · [Architecture](docs/architecture.md) · [Changelog](CHANGELOG.md)

## License

[MIT](LICENSE) © 2027 iEXExchanger
