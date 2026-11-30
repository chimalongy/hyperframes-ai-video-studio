import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
export const runtime = "nodejs";
export async function POST(request, { params }) {
  try {
    const { id } = await params;
    const body = await request.json();
    const allowed = ["kokoro_audio","whisper_transcription","scene_code","modal_submission","modal_render","finalize"];
    if (!allowed.includes(body.step)) return NextResponse.json({error:"Unknown pipeline step."},{status:400});
    if (body.sceneId && body.step !== "scene_code") {
      return NextResponse.json({error:"A scene can only be retried during scene code generation."},{status:400});
    }
    const rows = await db()`SELECT id,status,scenes,pipeline FROM video_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({error:"Video job not found."},{status:404});
    if (["running", "queued", "cancel_requested"].includes(rows[0].status)) {
      return NextResponse.json({error:"This video workflow is already active."},{status:409});
    }
    if (body.sceneId) {
      const job = rows[0];
      if (!job.scenes?.some(scene => scene.id === body.sceneId)) {
        return NextResponse.json({error:"Scene not found in this video job."},{status:404});
      }
      if (job.pipeline?.[`scene_code_${body.sceneId}`]?.status === "running") {
        return NextResponse.json({error:"This scene is already being generated."},{status:409});
      }
    }
    const rerendersVideo = body.step !== "finalize";
    await db()`UPDATE video_jobs SET status='queued',error=NULL,
      modal_call_id=CASE WHEN ${rerendersVideo}::boolean THEN NULL ELSE modal_call_id END,
      result=CASE WHEN ${rerendersVideo}::boolean THEN NULL ELSE result END,
      updated_at=NOW() WHERE id=${id}`;
    const started = await startCloudflareWorkflow("/retry", {
      kind:"video", jobId:id, startAt:body.step,
      ...(body.sceneId ? { sceneId:body.sceneId } : {})
    });
    return NextResponse.json({workflowId:started.workflowId,jobId:id,status:"queued"});
  } catch(error) { return NextResponse.json({error:error.message || "Could not retry pipeline step."},{status:500}); }
}
