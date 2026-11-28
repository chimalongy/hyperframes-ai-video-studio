import { defineConfig } from "@trigger.dev/sdk";
export default defineConfig({
  project: process.env.TRIGGER_PROJECT_REF,
  runtime: "node",
  logLevel: "info",
  maxDuration: 3600,
  retries: { enabled: true, maxAttempts: 3 }
});
