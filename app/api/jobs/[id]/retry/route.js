import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
export const runtime = "nodejs";
export async function POST(request, { params }) {
  let id;
  let queued = false;
  try {
    ({ id } = await params);
    const body = await request.json();
    const allowed = ["kokoro_audio","whisper_transcription","scene_code","modal_submission","modal_render","finalize"];
    if (!allowed.includes(body.step)) return NextResponse.json({error:"Unknown pipeline step."},{status:400});
    if (body.sceneId && body.step !== "scene_code") {
      return NextResponse.json({error:"A scene can only be retried during scene code generation."},{status:400});
    }
    const rows = await db()`SELECT id,status,scenes,pipeline,error FROM video_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({error:"Video job not found."},{status:404});
    const job = rows[0];
    if (["running", "queued", "cancel_requested"].includes(job.status)) {
      return NextResponse.json({error:"This video workflow is already active."},{status:409});
    }
    if (body.sceneId) {
      if (!job.scenes?.some(scene => scene.id === body.sceneId)) {
        return NextResponse.json({error:"Scene not found in this video job."},{status:404});
      }
      if (job.pipeline?.[`scene_code_${body.sceneId}`]?.status === "running") {
        return NextResponse.json({error:"This scene is already being generated."},{status:409});
      }
    }
    const previousError = ["scene_code", "modal_submission", "modal_render"].includes(body.step)
      ? (job.pipeline?.[`scene_code_${body.sceneId}`]?.error || job.pipeline?.modal_render?.error || job.error || null)
      : null;
    const rerendersVideo = body.step !== "finalize";
    const updated = await db()`UPDATE video_jobs SET status='queued',error=NULL,
      modal_call_id=CASE WHEN ${rerendersVideo}::boolean THEN NULL ELSE modal_call_id END,
      result=CASE WHEN ${rerendersVideo}::boolean THEN NULL ELSE result END,
      updated_at=NOW()
      WHERE id=${id} AND status NOT IN ('running','queued','cancel_requested')
      RETURNING id`;
    if (!updated.length) {
      return NextResponse.json({error:"This video workflow is already active."},{status:409});
    }
    queued = true;
    const started = await startCloudflareWorkflow("/retry", {
      kind:"video", jobId:id, startAt:body.step,
      ...(body.sceneId ? { sceneId:body.sceneId } : {}),
      ...(previousError ? { previousError:String(previousError).slice(0, 3000) } : {})
    });
    return NextResponse.json({workflowId:started.workflowId,jobId:id,status:"queued"});
  } catch(error) {
    if (queued && id) {
      try {
        await db()`UPDATE video_jobs SET status='failed',error=${String(error.message || error)},updated_at=NOW() WHERE id=${id} AND status='queued'`;
      } catch {}
    }
    return NextResponse.json({error:error.message || "Could not retry pipeline step."},{status:500});
  }
}
