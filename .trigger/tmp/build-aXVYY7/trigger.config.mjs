import {
  defineConfig
} from "./chunk-TN6WDRDC.mjs";
import "./chunk-4YTVXLYC.mjs";
import {
  init_esm
} from "./chunk-EWGQHHRJ.mjs";

// trigger.config.mjs
init_esm();
var trigger_config_default = defineConfig({
  project: process.env.TRIGGER_PROJECT_REF,
  runtime: "node",
  logLevel: "info",
  maxDuration: 3600,
  retries: { enabled: true, maxAttempts: 3 },
  build: {}
});
var resolveEnvVars = void 0;
export {
  trigger_config_default as default,
  resolveEnvVars
};
//# sourceMappingURL=trigger.config.mjs.map
