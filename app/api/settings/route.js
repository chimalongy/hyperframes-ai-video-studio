import { NextResponse } from "next/server";
import { getLlmSettings, LlmSettingsError, setDefaultLlmModel } from "@/lib/llm-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getLlmSettings();
    return NextResponse.json(settings, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = error instanceof LlmSettingsError ? error.status : 500;
    return NextResponse.json({ error: error.message || "Could not load LLM settings." }, { status });
  }
}

export async function PUT(request) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Settings must be provided as a JSON object." }, { status: 400 });
    }

    const defaultModelId = typeof body.defaultModelId === "string" ? body.defaultModelId.trim() : "";
    if (!defaultModelId) {
      return NextResponse.json({ error: "Select a default model." }, { status: 400 });
    }

    const settings = await setDefaultLlmModel(defaultModelId);
    return NextResponse.json(settings, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = error instanceof LlmSettingsError ? error.status : 500;
    return NextResponse.json({ error: error.message || "Could not update default LLM model." }, { status });
  }
}
