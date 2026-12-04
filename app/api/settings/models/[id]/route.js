import { NextResponse } from "next/server";
import { deleteLlmModel, LlmSettingsError, updateLlmModel } from "@/lib/llm-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function PUT(request, { params }) {
  try {
    const { id } = await params;
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }

    const updated = await updateLlmModel(id, body);
    return NextResponse.json(updated, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = error instanceof LlmSettingsError ? error.status : 500;
    return NextResponse.json({ error: error.message || "Could not update LLM model." }, { status });
  }
}

export async function DELETE(_request, { params }) {
  try {
    const { id } = await params;
    const result = await deleteLlmModel(id);
    return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    const status = error instanceof LlmSettingsError ? error.status : 500;
    return NextResponse.json({ error: error.message || "Could not delete LLM model." }, { status });
  }
}
