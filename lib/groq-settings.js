import { db } from "./db";

export const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";

export async function getGroqSettings() {
  const rows = await db()`SELECT groq_api_key,groq_model FROM app_settings WHERE id=1`;
  return {
    apiKey: rows[0]?.groq_api_key || "",
    model: rows[0]?.groq_model || DEFAULT_GROQ_MODEL
  };
}

export async function saveGroqSettings({ apiKey, model, clearApiKey = false }) {
  const rows = await db()`INSERT INTO app_settings (id,groq_api_key,groq_model)
    VALUES (1,CASE WHEN ${clearApiKey}::boolean THEN '' ELSE COALESCE(${apiKey}::text,'') END,${model}::text)
    ON CONFLICT (id) DO UPDATE SET
      groq_api_key=CASE
        WHEN ${clearApiKey}::boolean THEN ''
        WHEN COALESCE(${apiKey}::text,'')<>'' THEN ${apiKey}::text
        ELSE app_settings.groq_api_key
      END,
      groq_model=EXCLUDED.groq_model,
      updated_at=NOW()
    RETURNING groq_api_key,groq_model`;
  return {
    apiKey: rows[0]?.groq_api_key || "",
    model: rows[0]?.groq_model || DEFAULT_GROQ_MODEL
  };
}
