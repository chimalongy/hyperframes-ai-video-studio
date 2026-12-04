import crypto from "node:crypto";
import { db } from "./db";

export const DEFAULT_LLM_API_URL =
  "https://abisola-mercy-odeshola--ep-kimi-k3-1-pro-server.us-west.modal.direct";
export const DEFAULT_LLM_MODEL = "moonshotai/Kimi-K3.1-Pro";

const SEEDED_MODELS = [
  {
    id: "kimi-k3-1-pro",
    name: "Kimi K3.1 Pro",
    apiUrl: "https://abisola-mercy-odeshola--ep-kimi-k3-1-pro-server.us-west.modal.direct",
    modelId: "moonshotai/Kimi-K3.1-Pro",
  },
  {
    id: "glm-5-4",
    name: "GLM 5.4",
    apiUrl: "https://abisola-mercy-odeshola--ep-glm-5-4-server.us-west.modal.direct",
    modelId: "zai-org/GLM-5.4",
  },
];

let schemaReadyPromise = null;

export class LlmSettingsError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function normalizeEndpointUrl(rawUrl) {
  const value = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!value) throw new LlmSettingsError("Enter an endpoint URL.");
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new LlmSettingsError("Enter a valid https:// endpoint URL.");
  }
  if (parsed.protocol !== "https:") {
    throw new LlmSettingsError("Endpoint URL must start with https://.");
  }
  const normalized = `${parsed.origin}${parsed.pathname}`
    .replace(/\/+$/, "")
    .replace(/\/v1\/chat\/completions$/i, "");
  if (!normalized || normalized.length > 500) {
    throw new LlmSettingsError("Endpoint URL must be no longer than 500 characters.");
  }
  return normalized;
}

export function normalizeLlmModelInput(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new LlmSettingsError("Model details must be provided as a JSON object.");
  }
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 120) {
    throw new LlmSettingsError("Enter a model name between 1 and 120 characters.");
  }
  const apiUrl = normalizeEndpointUrl(input.apiUrl);
  const modelId = typeof input.modelId === "string" ? input.modelId.trim() : "";
  if (!modelId || modelId.length > 200) {
    throw new LlmSettingsError("Enter an LLM Model ID between 1 and 200 characters.");
  }
  return { name, apiUrl, modelId };
}

export function getLlmEnvConfig() {
  const apiUrl = (process.env.LLM_API_URL || "").trim().replace(/\/+$/, "").replace(/\/v1\/chat\/completions$/i, "");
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
  if (!config.tokenId) missing.push("MODAL_PROXY_TOKEN_ID");
  if (!config.tokenSecret) missing.push("MODAL_PROXY_TOKEN_SECRET");
  if (missing.length) {
    throw new LlmSettingsError(
      `Missing Modal proxy credentials: ${missing.join(", ")}. Configure them in .env.`
    );
  }
  return config;
}

async function ensureLlmSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      const sql = db();
      await sql`CREATE TABLE IF NOT EXISTS llm_models (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        api_url TEXT NOT NULL,
        model_id TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
      await sql`CREATE TABLE IF NOT EXISTS app_settings (
        id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
        llm_model TEXT NOT NULL DEFAULT 'moonshotai/Kimi-K3.1-Pro',
        default_llm_model_id TEXT REFERENCES llm_models(id) ON DELETE SET NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )`;
      await sql`ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS llm_model TEXT NOT NULL DEFAULT 'moonshotai/Kimi-K3.1-Pro'`;
      await sql`ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS default_llm_model_id TEXT REFERENCES llm_models(id) ON DELETE SET NULL`;

      const existing = await sql`SELECT COUNT(*)::int AS count FROM llm_models`;
      if (!existing[0]?.count) {
        const env = getLlmEnvConfig();
        for (const seed of SEEDED_MODELS) {
          await sql`INSERT INTO llm_models (id, name, api_url, model_id)
            VALUES (${seed.id}, ${seed.name}, ${seed.apiUrl}, ${seed.modelId})
            ON CONFLICT (id) DO NOTHING`;
        }
        let defaultId = SEEDED_MODELS[0].id;
        if (env.apiUrl && env.envModel) {
          const matched = SEEDED_MODELS.find(
            item => item.apiUrl === env.apiUrl && item.modelId === env.envModel
          );
          if (matched) {
            defaultId = matched.id;
          } else {
            defaultId = "env-default";
            await sql`INSERT INTO llm_models (id, name, api_url, model_id)
              VALUES (${defaultId}, ${env.envModel}, ${env.apiUrl}, ${env.envModel})
              ON CONFLICT (id) DO NOTHING`;
          }
        }
        await sql`INSERT INTO app_settings (id, llm_model, default_llm_model_id)
          VALUES (1, ${env.envModel || DEFAULT_LLM_MODEL}, ${defaultId})
          ON CONFLICT (id) DO UPDATE SET
            default_llm_model_id = COALESCE(app_settings.default_llm_model_id, EXCLUDED.default_llm_model_id)`;
      }
    })().catch(error => {
      schemaReadyPromise = null;
      throw error;
    });
  }
  await schemaReadyPromise;
}

function mapModelRow(row) {
  return {
    id: row.id,
    name: row.name,
    apiUrl: row.api_url,
    modelId: row.model_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getLlmSettings() {
  const env = getLlmEnvConfig();
  await ensureLlmSchema();
  const sql = db();
  const [modelRows, settingRows] = await Promise.all([
    sql`SELECT id, name, api_url, model_id, created_at, updated_at
        FROM llm_models
        ORDER BY created_at ASC, name ASC`,
    sql`SELECT default_llm_model_id, llm_model FROM app_settings WHERE id=1`,
  ]);

  const models = modelRows.map(mapModelRow);
  const requestedDefaultId = settingRows[0]?.default_llm_model_id || null;
  let activeModel = models.find(item => item.id === requestedDefaultId) || models[0] || null;

  if (activeModel && activeModel.id !== requestedDefaultId) {
    await sql`INSERT INTO app_settings (id, llm_model, default_llm_model_id)
      VALUES (1, ${activeModel.modelId}, ${activeModel.id})
      ON CONFLICT (id) DO UPDATE SET
        llm_model = EXCLUDED.llm_model,
        default_llm_model_id = EXCLUDED.default_llm_model_id,
        updated_at = NOW()`;
  }

  if (!activeModel) {
    const fallbackUrl = env.apiUrl || DEFAULT_LLM_API_URL;
    const fallbackModelId = env.envModel || DEFAULT_LLM_MODEL;
    activeModel = {
      id: "env-fallback",
      name: fallbackModelId,
      apiUrl: fallbackUrl,
      modelId: fallbackModelId,
    };
  }

  return {
    apiUrl: activeModel.apiUrl,
    model: activeModel.modelId,
    defaultModelId: activeModel.id,
    activeModel,
    models,
    hasTokenId: Boolean(env.tokenId),
    hasTokenSecret: Boolean(env.tokenSecret),
    configured: Boolean(env.tokenId && env.tokenSecret && activeModel.apiUrl && activeModel.modelId),
  };
}

export async function assertLlmReady() {
  const env = assertLlmEnvConfig();
  const settings = await getLlmSettings();
  if (!settings.activeModel?.apiUrl || !settings.activeModel?.modelId) {
    throw new LlmSettingsError("No active LLM model is configured. Add one on the Settings page.");
  }
  return {
    apiUrl: settings.activeModel.apiUrl,
    modelId: settings.activeModel.modelId,
    tokenId: env.tokenId,
    tokenSecret: env.tokenSecret,
    settings,
  };
}

export async function createLlmModel(input, { makeDefault = false } = {}) {
  const { name, apiUrl, modelId } = normalizeLlmModelInput(input);
  await ensureLlmSchema();
  const id = crypto.randomUUID();
  const rows = await db()`INSERT INTO llm_models (id, name, api_url, model_id)
    VALUES (${id}, ${name}, ${apiUrl}, ${modelId})
    RETURNING id, name, api_url, model_id, created_at, updated_at`;
  if (makeDefault) {
    await setDefaultLlmModel(id);
  }
  return {
    model: mapModelRow(rows[0]),
    settings: await getLlmSettings(),
  };
}

export async function updateLlmModel(id, input) {
  if (!id || typeof id !== "string") {
    throw new LlmSettingsError("Model ID is required.");
  }
  const { name, apiUrl, modelId } = normalizeLlmModelInput(input);
  await ensureLlmSchema();
  const rows = await db()`UPDATE llm_models
    SET name = ${name}, api_url = ${apiUrl}, model_id = ${modelId}, updated_at = NOW()
    WHERE id = ${id}
    RETURNING id, name, api_url, model_id, created_at, updated_at`;
  if (!rows.length) {
    throw new LlmSettingsError("LLM model not found.", 404);
  }
  await db()`UPDATE app_settings
    SET llm_model = ${modelId}, updated_at = NOW()
    WHERE id = 1 AND default_llm_model_id = ${id}`;
  return {
    model: mapModelRow(rows[0]),
    settings: await getLlmSettings(),
  };
}

export async function deleteLlmModel(id) {
  if (!id || typeof id !== "string") {
    throw new LlmSettingsError("Model ID is required.");
  }
  await ensureLlmSchema();
  const sql = db();
  const allRows = await sql`SELECT id FROM llm_models ORDER BY created_at ASC, name ASC`;
  if (!allRows.some(row => row.id === id)) {
    throw new LlmSettingsError("LLM model not found.", 404);
  }
  if (allRows.length <= 1) {
    throw new LlmSettingsError("At least one LLM model must remain configured.", 409);
  }
  const deleted = await sql`DELETE FROM llm_models WHERE id = ${id} RETURNING id`;
  if (!deleted.length) {
    throw new LlmSettingsError("LLM model not found.", 404);
  }
  return {
    deleted: true,
    id,
    settings: await getLlmSettings(),
  };
}

export async function setDefaultLlmModel(id) {
  if (!id || typeof id !== "string") {
    throw new LlmSettingsError("Select a valid model ID.");
  }
  await ensureLlmSchema();
  const sql = db();
  const rows = await sql`SELECT id, model_id FROM llm_models WHERE id = ${id}`;
  if (!rows.length) {
    throw new LlmSettingsError("Selected LLM model was not found.", 404);
  }
  await sql`INSERT INTO app_settings (id, llm_model, default_llm_model_id)
    VALUES (1, ${rows[0].model_id}, ${rows[0].id})
    ON CONFLICT (id) DO UPDATE SET
      llm_model = EXCLUDED.llm_model,
      default_llm_model_id = EXCLUDED.default_llm_model_id,
      updated_at = NOW()`;
  return getLlmSettings();
}
