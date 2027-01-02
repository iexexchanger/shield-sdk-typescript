#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { Shield, ShieldError } from "./index.js";
try {
  const input = JSON.parse(readFileSync(0, "utf8"));
  console.log(
    JSON.stringify(
      await Shield.fromEnvironment().checks.assess(input, process.env.SHIELD_REQUEST_KEY),
    ),
  );
} catch (error) {
  console.error(error instanceof ShieldError ? error.userMessage : "Invalid JSON");
  process.exitCode = 1;
}
