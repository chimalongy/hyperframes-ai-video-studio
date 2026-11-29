import { NextResponse } from "next/server";
import { getGroqSettings, saveGroqSettings } from "@/lib/groq-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const settings = await getGroqSettings();
    return NextResponse.json({
      hasApiKey: Boolean(settings.apiKey),
      model: settings.model
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Could not load Groq settings." }, { status: 500 });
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
      return NextResponse.json({ error: "Enter a Groq model ID no longer than 200 characters." }, { status: 400 });
    }
    if (body.apiKey !== undefined && typeof body.apiKey !== "string") {
      return NextResponse.json({ error: "The Groq API key must be a string." }, { status: 400 });
    }
    if (body.clearApiKey !== undefined && typeof body.clearApiKey !== "boolean") {
      return NextResponse.json({ error: "clearApiKey must be a boolean." }, { status: 400 });
    }

    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : null;
    if (apiKey && apiKey.length > 512) {
      return NextResponse.json({ error: "The Groq API key is too long." }, { status: 400 });
    }

    const settings = await saveGroqSettings({
      apiKey,
      model,
      clearApiKey: body.clearApiKey === true
    });
    return NextResponse.json({
      hasApiKey: Boolean(settings.apiKey),
      model: settings.model
    }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error.message || "Could not save Groq settings." }, { status: 500 });
  }
}
