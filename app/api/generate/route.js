import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { tasks } from "@trigger.dev/sdk";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function POST(request) {
  let jobId;
  try {
    const body = await request.json();
    const script = typeof body.script === "string" ? body.script : "";
    const apiKey = typeof body.apiKey === "string" ? body.apiKey.trim() : "";

    if (script.trim().length < 80) {
      return NextResponse.json({ error: "Paste a script with at least 80 characters." }, { status: 400 });
    }
    if (!apiKey) {
      return NextResponse.json({ error: "Gemini API key is required." }, { status: 400 });
    }

    const settings = {
      width: Number(body.settings?.width) === 1920 ? 1920 : 1080,
      height: Number(body.settings?.height) === 1080 ? 1080 : 1920,
      fps: [24, 30, 60].includes(Number(body.settings?.fps)) ? Number(body.settings.fps) : 30,
      sceneSeconds: Math.min(12, Math.max(3, Number(body.settings?.sceneSeconds) || 7)),
      style: String(body.settings?.style || "Dark premium technology documentary; black/charcoal backgrounds, white typography, restrained cyan and amber accents.")
    };

    jobId = crypto.randomUUID();
    const sql = db();
    await sql`INSERT INTO scene_generation_jobs (id, status, stage) VALUES (${jobId}, 'queued', 'queued')`;

    const handle = await tasks.trigger("generate-scenes", {
      jobId,
      script,
      apiKey,
      settings
    });

    await sql`UPDATE scene_generation_jobs SET trigger_run_id=${handle.id}, updated_at=NOW() WHERE id=${jobId}`;
    return NextResponse.json({ jobId, runId: handle.id, status: "queued" }, { status: 202 });
  } catch (error) {
    if (jobId) {
      try {
        await db()`UPDATE scene_generation_jobs SET status='failed',stage='failed',error=${String(error.message || error)},updated_at=NOW() WHERE id=${jobId}`;
      } catch (persistError) {
        console.error("Could not save scene-generation queue failure:", persistError);
      }
    }
    console.error("Could not queue scene generation:", error);
    return NextResponse.json({ error: error.message || "Could not queue scene generation." }, { status: 500 });
  }
}
