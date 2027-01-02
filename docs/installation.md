# Development installation

Use Node.js 22 or later and run `npm install` followed by `npm run build` in the SDK directory. Run `npm test` to verify it locally.

## Offline check

This example uses a synthetic secret. It makes no network request.

```ts
import { Shield } from "@iexexchanger/shield";

const features = Shield.local().mail.features("demo@example.org", "a".repeat(48));
console.log(features.domain);
```

For a connected client set SHIELD_URL and SHIELD_API_KEY on your server. Set SHIELD_ENVIRONMENT to test or live, and optionally SHIELD_DOMAIN and SHIELD_LANGUAGE. Keep keys and private routes out of logs and browser bundles.
