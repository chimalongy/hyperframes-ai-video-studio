import { getGroqSettings } from "./groq-settings";

const WORKFLOW_CONFIG_KEYS = [
  "DATABASE_URL",
  "KOKORO_API_URL", "KOKORO_VOICE", "KOKORO_SPEED",
  "WHISPER_API_URL", "WHISPER_LANGUAGE",
  "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET", "R2_PUBLIC_URL",
  "MODAL_RENDER_API_URL"
];

export async function getWorkflowConfig() {
  const config = {};
  for (const key of WORKFLOW_CONFIG_KEYS) {
    const value = process.env[key];
    if (value !== undefined && value !== "") config[key] = value;
  }
  const required = ["DATABASE_URL", "KOKORO_API_URL", "WHISPER_API_URL", "R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_PUBLIC_URL", "MODAL_RENDER_API_URL"];
  const missing = required.filter(key => !config[key]);
  if (missing.length) throw new Error(`Missing application environment variables: ${missing.join(", ")}`);
  const groqSettings = await getGroqSettings();
  if (!groqSettings.apiKey) throw new Error("GROQ_API_KEY is not configured. Save it in the Settings page.");
  config.GROQ_API_KEY = groqSettings.apiKey;
  config.GROQ_MODEL = groqSettings.model;
  return config;
}

export async function startCloudflareWorkflow(path, payload) {
  const base = process.env.CLOUDFLARE_WORKFLOWS_URL?.replace(/\/$/, "");
  if (!base) throw new Error("CLOUDFLARE_WORKFLOWS_URL is not configured.");
  const response = await fetch(`${base}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...payload, config: await getWorkflowConfig() }),
    cache: "no-store"
  });
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = { error: raw }; }
  if (!response.ok) throw new Error(data.error || `Cloudflare Workflow API returned ${response.status}.`);
  return data;
}
