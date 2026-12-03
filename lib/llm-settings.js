import { db } from "./db";

export const DEFAULT_LLM_API_URL =
  "https://abisola-mercy-odeshola--ep-kimi-k3-1-pro-server.us-west.modal.direct";
export const DEFAULT_LLM_MODEL = "moonshotai/Kimi-K3.1-Pro";

export function getLlmEnvConfig() {
  const apiUrl = (process.env.LLM_API_URL || "").trim().replace(/\/+$/, "");
  const tokenId = (
    process.env.MODAL_PROXY_TOKEN_ID ||
    process.env.MODALKEY ||
    process.env.MODAL_KEY ||
    process.env.MODALTOKENID ||
    ""
  ).trim();
  const tokenSecret = (
    process.env.MODAL_PROXY_TOKEN_SECRET ||
    process.env.MODALSECRETE ||
    process.env.MODAL_SECRET ||
    process.env.MODALTOKENSECRETE ||
    ""
  ).trim();
  const envModel = (process.env.LLM_MODEL || "").trim();

  return {
    apiUrl,
    tokenId,
    tokenSecret,
    envModel: envModel || DEFAULT_LLM_MODEL,
  };
}

export function assertLlmEnvConfig() {
  const config = getLlmEnvConfig();
  const missing = [];
  if (!config.apiUrl) missing.push("LLM_API_URL");
  if (!config.tokenId) missing.push("MODAL_PROXY_TOKEN_ID");
  if (!config.tokenSecret) missing.push("MODAL_PROXY_TOKEN_SECRET");
  if (missing.length) {
    throw new Error(
      `Missing LLM environment variables: ${missing.join(", ")}. Configure them in .env.`
    );
  }
  return config;
}

export async function getLlmSettings() {
  const env = getLlmEnvConfig();
  let dbModel = "";
  try {
    const rows = await db()`SELECT llm_model FROM app_settings WHERE id=1`;
    dbModel = rows[0]?.llm_model?.trim() || "";
  } catch {
    // Allow reading env defaults even before the app_settings migration is re-run.
  }

  return {
    apiUrl: env.apiUrl,
    hasTokenId: Boolean(env.tokenId),
    hasTokenSecret: Boolean(env.tokenSecret),
    configured: Boolean(env.apiUrl && env.tokenId && env.tokenSecret),
    model: dbModel || env.envModel || DEFAULT_LLM_MODEL,
  };
}

export async function saveLlmModel(model) {
  const cleanModel = String(model || "").trim();
  try {
    await db()`ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS llm_model TEXT NOT NULL DEFAULT 'moonshotai/Kimi-K3.1-Pro'`;
  } catch {
    // Ignore if table does not exist yet; INSERT below will surface schema issues.
  }
  const rows = await db()`INSERT INTO app_settings (id, llm_model)
    VALUES (1, ${cleanModel}::text)
    ON CONFLICT (id) DO UPDATE SET
      llm_model = EXCLUDED.llm_model,
      updated_at = NOW()
    RETURNING llm_model`;

  const env = getLlmEnvConfig();
  return {
    apiUrl: env.apiUrl,
    hasTokenId: Boolean(env.tokenId),
    hasTokenSecret: Boolean(env.tokenSecret),
    configured: Boolean(env.apiUrl && env.tokenId && env.tokenSecret),
    model: rows[0]?.llm_model || cleanModel || env.envModel || DEFAULT_LLM_MODEL,
  };
}
