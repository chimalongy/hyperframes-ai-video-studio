import { GoogleGenAI } from "@google/genai";

export function getGeminiClient(apiKey) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error("Add your Gemini API key before generating scenes.");
  }
  return new GoogleGenAI({
    apiKey: apiKey.trim(),
    timeout: 600_000,
    maxRetries: 1
  });
}

export function getModel() {
  return process.env.GEMINI_MODEL || "gemini-2.5-flash";
}

export async function generateJson({ apiKey, prompt, schema }) {
  const ai = getGeminiClient(apiKey);
  const response = await ai.models.generateContent({
    model: getModel(),
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      ...(schema ? { responseSchema: schema } : {}),
      temperature: 0.7
    }
  });

  const raw = response.text || "";
  try {
    return JSON.parse(raw);
  } catch {
    const cleaned = raw.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
    try {
      return JSON.parse(cleaned);
    } catch {
      throw new Error("Gemini returned invalid JSON. Try again or use a different model.");
    }
  }
}