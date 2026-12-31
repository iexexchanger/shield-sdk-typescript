import { Shield, ShieldError } from "@iexexchanger/shield-sdk-typescript";

/**
 * Run one console example without logging raw errors or connection settings.
 * A caller can handle the recovery action separately from a business refusal.
 *
 * @param {(client: Shield) => Promise<void>} example
 */
export async function runShieldExample(example) {
  try {
    await example(Shield.fromEnvironment());
  } catch (error) {
    const action =
      error instanceof ShieldError
        ? error.recoveryAction()
        : "Check the example input and server configuration.";
    console.error(action);
    process.exitCode = 1;
  }
}
