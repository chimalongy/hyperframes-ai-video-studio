import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request) {
  let id;
  try {
    const body = await request.json();
    if (!body.script || !Array.isArray(body.scenes) || !body.scenes.length) {
      return NextResponse.json({ error:"Script and generated scenes are required." }, { status:400 });
    }
    id = crypto.randomUUID();
    await db()`INSERT INTO video_jobs (id,status,stage,video_title,script,settings,scenes,pipeline)
      VALUES (${id},'queued','queued',${body.videoTitle || "Untitled video"},${body.script},
      ${JSON.stringify(body.settings || {})}::jsonb,${JSON.stringify(body.scenes)}::jsonb,'{}'::jsonb)`;
    const started = await startCloudflareWorkflow("/start-video", { jobId:id });
    return NextResponse.json({ jobId:id, workflowId:started.workflowId, status:"queued" }, { status:202 });
  } catch (error) {
    if (id) {
      try { await db()`UPDATE video_jobs SET status='failed',stage='failed',error=${String(error.message||error)},updated_at=NOW() WHERE id=${id}`; } catch {}
    }
    return NextResponse.json({ error:error.message || "Could not start video workflow." }, { status:500 });
  }
}
