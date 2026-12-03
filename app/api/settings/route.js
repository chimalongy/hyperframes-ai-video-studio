import { NextResponse } from "next/server";
import { getLlmSettings, saveLlmModel } from "@/lib/llm-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getLlmSettings();
    return NextResponse.json(settings, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Could not load LLM settings." }, { status: 500 });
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

    const model = typeof body.model === "string" ? body.model.trim() : "";
    if (!model || model.length > 200) {
      return NextResponse.json({ error: "Enter a model ID no longer than 200 characters." }, { status: 400 });
    }

    const settings = await saveLlmModel(model);
    return NextResponse.json(settings, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Could not save LLM settings." }, { status: 500 });
  }
}
