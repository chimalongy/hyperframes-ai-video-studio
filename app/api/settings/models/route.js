import { NextResponse } from "next/server";
import { createLlmModel, LlmSettingsError } from "@/lib/llm-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }

    const makeDefault = body?.makeDefault === true;
    const created = await createLlmModel(body, { makeDefault });
    return NextResponse.json(created, { status: 201, headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = error instanceof LlmSettingsError ? error.status : 500;
    return NextResponse.json({ error: error.message || "Could not add LLM model." }, { status });
  }
}
