import { Shield } from "@iexexchanger/shield";

const features = Shield.local().mail.features("demo@example.org", "a".repeat(48));
console.log(features.domain);
