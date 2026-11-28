import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { tasks } from "@trigger.dev/sdk";
import { db } from "@/lib/db";
export const runtime = "nodejs";
export async function POST(request) {
  try {
    const body = await request.json();
    if (!body.script || !Array.isArray(body.scenes) || !body.scenes.length) return NextResponse.json({error:"Script and generated scenes are required."},{status:400});
    const id = crypto.randomUUID();
    const sql = db();
    await sql`INSERT INTO video_jobs (id,status,stage,video_title,script,settings,scenes) VALUES (${id},'queued','queued',${body.videoTitle || "Untitled video"},${body.script},${JSON.stringify(body.settings || {})}::jsonb,${JSON.stringify(body.scenes)}::jsonb)`;
    const handle = await tasks.trigger("generate-video", { jobId:id });
    await sql`UPDATE video_jobs SET trigger_run_id=${handle.id}, updated_at=NOW() WHERE id=${id}`;
    return NextResponse.json({jobId:id,runId:handle.id,status:"queued"});
  } catch(e) { console.error("Create job failed",e); return NextResponse.json({error:e.message || "Could not queue video job."},{status:500}); }
}
