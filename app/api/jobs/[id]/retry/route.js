import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
export const runtime = "nodejs";
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json();
    const allowed = ["kokoro_audio","whisper_transcription","modal_submission","modal_render","finalize"];
    if (!allowed.includes(body.step)) return NextResponse.json({error:"Unknown pipeline step."},{status:400});
    const rows = await db()`SELECT id FROM video_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({error:"Video job not found."},{status:404});
    await db()`UPDATE video_jobs SET status='queued',error=NULL,updated_at=NOW() WHERE id=${id}`;
    const started = await startCloudflareWorkflow("/retry", { kind:"video", jobId:id, startAt:body.step });
    return NextResponse.json({workflowId:started.workflowId,jobId:id,status:"queued"});
  } catch(error) { return NextResponse.json({error:error.message || "Could not retry pipeline step."},{status:500}); }
}
