import { NextResponse } from "next/server";
import { buildLlmJsonRequest, buildScenePlanPrompt, scenePlanSchema } from "@/cloudflare/prompts.js";
import { getLlmSettings } from "@/lib/llm-settings";

export const runtime = "nodejs";

export async function POST(request) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }
    const script = typeof body.script === "string" ? body.script : "";
    if (script.trim().length < 80) {
      return NextResponse.json({ error: "Paste a script with at least 80 characters." }, { status: 400 });
    }

    const settings = {
      width: Number(body.settings?.width) === 1920 ? 1920 : 1080,
      height: Number(body.settings?.height) === 1080 ? 1080 : 1920,
      fps: [24, 30, 60].includes(Number(body.settings?.fps)) ? Number(body.settings.fps) : 30,
      sceneSeconds: Math.min(12, Math.max(3, Number(body.settings?.sceneSeconds) || 7)),
      style: String(body.settings?.style || "Dark premium technology documentary.")
    };
    const { model } = await getLlmSettings();

    return NextResponse.json({
      request: buildLlmJsonRequest(buildScenePlanPrompt(script, settings), scenePlanSchema, model)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not build scene-planning request:", error);
    return NextResponse.json({ error: error.message || "Could not build scene-planning request." }, { status: 500 });
  }
}
