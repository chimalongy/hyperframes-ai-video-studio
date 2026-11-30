import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
import { normalizeScenePlan } from "@/lib/scene-plan";

export const runtime = "nodejs";

export async function POST(request, { params }) {
  let id;
  let planWasSaved = false;
  try {
    ({ id } = await params);
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }

    const rows = await db()`SELECT id,status,script,settings FROM video_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({ error: "Video job not found." }, { status: 404 });
    const job = rows[0];
    if (["queued", "running", "cancel_requested"].includes(job.status)) {
      return NextResponse.json({ error: "Wait until the current video workflow stops before changing its scene plan." }, { status: 409 });
    }

    let plan;
    try {
      plan = normalizeScenePlan(body?.plan, job.settings || {});
    } catch (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    const settings = { ...(job.settings || {}), creativeDirection: plan.creativeDirection };
    const now = new Date().toISOString();
    const sceneResult = { ...plan, settings };
    const pipeline = {
      kokoro_audio: {
        status: "pending",
        label: "Generate narration for updated scene plan",
        updatedAt: now
      }
    };
    const updated = await db()`WITH updated_job AS (
        UPDATE video_jobs
        SET status='queued',stage='kokoro_audio',error=NULL,progress='{}'::jsonb,
          pipeline=${JSON.stringify(pipeline)}::jsonb,result=NULL,modal_call_id=NULL,workflow_id=NULL,
          video_title=${plan.videoTitle},settings=${JSON.stringify(settings)}::jsonb,
          scenes=${JSON.stringify(plan.scenes)}::jsonb,updated_at=NOW()
        WHERE id=${id} AND status NOT IN ('queued','running','cancel_requested')
        RETURNING id
      ),
      removed_assets AS (
        DELETE FROM video_job_assets
        WHERE job_id=(SELECT id FROM updated_job)
        RETURNING id
      ),
      updated_source AS (
        UPDATE scene_generation_jobs
        SET status='completed',stage='completed',error=NULL,
          result=${JSON.stringify(sceneResult)}::jsonb,
          pipeline=COALESCE(pipeline,'{}'::jsonb)||${JSON.stringify({
            script_analysis: {
              status: "completed",
              label: "Scene plan updated manually",
              updatedAt: now,
              completedAt: now,
              manual: true
            }
          })}::jsonb,
          pipeline_data=COALESCE(pipeline_data,'{}'::jsonb)||${JSON.stringify({
            plan,
            scenes: plan.scenes,
            settings,
            sceneCode: {}
          })}::jsonb,
          updated_at=NOW()
        WHERE pipeline_data->>'videoJobId'=(SELECT id FROM updated_job)
        RETURNING id
      )
      SELECT id FROM updated_job`;
    if (!updated.length) return NextResponse.json({ error: "The video job is active or could not be updated." }, { status: 409 });
    planWasSaved = true;

    const started = await startCloudflareWorkflow("/retry", {
      kind: "video",
      jobId: id,
      startAt: "kokoro_audio"
    });
    return NextResponse.json({
      saved: true,
      status: "queued",
      jobId: id,
      workflowId: started.workflowId,
      scenes: plan.scenes.length
    }, { status: 202 });
  } catch (error) {
    console.error("Could not save updated scene plan:", error);
    if (planWasSaved && id) {
      try {
        await db()`UPDATE video_jobs SET status='failed',stage='kokoro_audio',
          error=${String(error.message || error)},
          pipeline=jsonb_build_object('kokoro_audio',jsonb_build_object(
            'status','failed','label','Generate narration for updated scene plan',
            'error',${String(error.message || error)},'updatedAt',NOW()::text
          )),
          updated_at=NOW() WHERE id=${id}`;
      } catch (updateError) {
        console.error("Could not record scene-plan restart failure:", updateError);
      }
    }
    return NextResponse.json({ error: error.message || "Could not save updated scene plan." }, { status: 500 });
  }
}
