# Install iEX Shield

Use Node.js 22 or later. The SDK is an ES module for server applications. Run this command in your application directory to install the SDK from [npm](https://www.npmjs.com/package/@iexexchanger/shield).

```sh
npm install @iexexchanger/shield
```

Check the installed version with `npm ls @iexexchanger/shield`. You can run the following example without a Shield account or a network connection.

```ts
import { Shield } from "@iexexchanger/shield";

const attempt = Shield.local().checks.prepareScreen({ email: "alex@example.com" });
console.log(attempt.attempt_id);
```

This prepares a signup request locally. To get a decision, [connect your site](../README.md#connect) and [check a signup](../README.md#check-a-signup).
