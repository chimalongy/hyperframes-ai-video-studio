import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
import { getGroqSettings } from "@/lib/groq-settings";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request) {
  let jobId;
  try {
    const body = await request.json();
    const script = typeof body.script === "string" ? body.script : "";
    if (script.trim().length < 80) return NextResponse.json({ error:"Paste a script with at least 80 characters." }, { status:400 });
    if (!(await getGroqSettings()).apiKey) return NextResponse.json({ error:"GROQ_API_KEY is not configured. Save it in the Settings page." }, { status:400 });
    const settings = {
      width:Number(body.settings?.width) === 1920 ? 1920 : 1080,
      height:Number(body.settings?.height) === 1080 ? 1080 : 1920,
      fps:[24,30,60].includes(Number(body.settings?.fps)) ? Number(body.settings.fps) : 30,
      sceneSeconds:Math.min(12,Math.max(3,Number(body.settings?.sceneSeconds)||7)),
      style:String(body.settings?.style || "Dark premium technology documentary.")
    };
    jobId = crypto.randomUUID();
    await db()`INSERT INTO scene_generation_jobs (id,status,stage,script,pipeline,pipeline_data)
      VALUES (${jobId},'queued','queued',${script},'{}'::jsonb,${JSON.stringify({settings})}::jsonb)`;
    const started = await startCloudflareWorkflow("/start-scene", { jobId, settings });
    return NextResponse.json({ jobId, workflowId:started.workflowId, status:"queued" }, { status:202 });
  } catch (error) {
    if (jobId) {
      try { await db()`UPDATE scene_generation_jobs SET status='failed',stage='failed',error=${String(error.message||error)},updated_at=NOW() WHERE id=${jobId}`; } catch {}
    }
    return NextResponse.json({ error:error.message || "Could not start scene generation." }, { status:500 });
  }
}
