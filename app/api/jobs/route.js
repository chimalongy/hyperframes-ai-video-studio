import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
import { assertLlmReady } from "@/lib/llm-settings";

export const runtime = "nodejs";
export const maxDuration = 60;

function completeCode(code) {
  return code && ["html", "css", "javascript", "designNotes"]
    .every(field => typeof code[field] === "string" && code[field].trim());
}

export async function POST(request) {
  let id;
  let sourceJobId;
  let sourceJob;
  let postId = null;
  let restartingExisting = false;
  try {
    const body = await request.json();
    let script = body.script;
    let videoTitle = body.videoTitle || "Untitled video";
    let scenes = body.scenes;
    let settings = body.settings || {};
    let creativeDirection = body.creativeDirection || "";
    if (body.postId !== undefined) {
      if (typeof body.postId !== "string") {
        return NextResponse.json({ error:"Post ID must be a string." }, { status:400 });
      }
      postId = body.postId;
    }

    if (body.sceneGenerationJobId) {
      if (typeof body.sceneGenerationJobId !== "string") {
        return NextResponse.json({ error:"Scene generation job ID must be a string." }, { status:400 });
      }
      sourceJobId = body.sceneGenerationJobId;
      const sourceRows = await db()`SELECT id,script,result,pipeline,pipeline_data,post_id
        FROM scene_generation_jobs WHERE id=${sourceJobId}`;
      if (!sourceRows.length) return NextResponse.json({ error:"Scene generation job not found." }, { status:404 });

      sourceJob = sourceRows[0];
      if (postId && sourceJob.post_id && postId !== sourceJob.post_id) {
        return NextResponse.json({ error:"The scene job belongs to a different Post." }, { status:400 });
      }
      postId = sourceJob.post_id || postId;
      const existingVideoId = sourceJob.pipeline_data?.videoJobId;
      if (existingVideoId) {
        const existingRows = await db()`SELECT id,status,workflow_id,pipeline FROM video_jobs WHERE id=${existingVideoId}`;
        if (existingRows.length) {
          id = existingRows[0].id;
          const existing = existingRows[0];
          const active = ["queued", "running", "cancel_requested"].includes(existing.status);
          const completedWithTimedCode = existing.status === "completed" && Boolean(existing.pipeline?.scene_code);
          if (active || completedWithTimedCode) {
            return NextResponse.json({
              jobId:existing.id,
              workflowId:existing.workflow_id,
              status:existing.status,
              reused:true
            }, { status:202 });
          }
          restartingExisting = true;
        }
      }

      const plan = sourceJob.pipeline_data?.plan || sourceJob.result || {};
      const sourceScenes = Array.isArray(plan.scenes)
        ? plan.scenes
        : Array.isArray(sourceJob.pipeline_data?.scenes) ? sourceJob.pipeline_data.scenes : [];
      const codeMap = sourceJob.pipeline_data?.sceneCode || {};
      scenes = sourceScenes.map(scene => {
        const code = codeMap[scene.id] || scene.code;
        const codeWasManual = sourceJob.pipeline?.[`scene_code_${scene.id}`]?.manual;
        const prepared = { ...scene };
        if (codeWasManual && code) prepared.code = code;
        else delete prepared.code;
        return prepared;
      });
      script = sourceJob.script;
      videoTitle = sourceJob.result?.videoTitle || plan.videoTitle || videoTitle;
      settings = sourceJob.result?.settings || sourceJob.pipeline_data?.settings || settings;
      creativeDirection = plan.creativeDirection || sourceJob.result?.creativeDirection || creativeDirection;
    }

    if (postId) {
      const postRows = await db()`SELECT id,deleting_at FROM posts WHERE id=${postId}`;
      if (!postRows.length) return NextResponse.json({ error:"Post not found." }, { status:404 });
      if (postRows[0].deleting_at) return NextResponse.json({ error:"This Post is being deleted and cannot start another workflow." }, { status:409 });
    }
    if (!script || !Array.isArray(scenes) || !scenes.length) {
      return NextResponse.json({ error:"Script and scenes are required." }, { status:400 });
    }
    if (scenes.some(scene => !completeCode(scene.code))) {
      try {
        await assertLlmReady();
      } catch (error) {
        return NextResponse.json({ error: error.message }, { status: error.status || 400 });
      }
    }
    settings = { ...settings, creativeDirection };

    if (!id) id = crypto.randomUUID();
    if (restartingExisting) {
      await db()`DELETE FROM video_job_assets WHERE job_id=${id}`;
      await db()`UPDATE video_jobs SET status='queued',stage='queued',error=NULL,
        progress='{}'::jsonb,pipeline='{}'::jsonb,result=NULL,modal_call_id=NULL,workflow_id=NULL,
        video_title=${videoTitle},script=${script},settings=${JSON.stringify(settings)}::jsonb,
        scenes=${JSON.stringify(scenes)}::jsonb,post_id=${postId},updated_at=NOW() WHERE id=${id}`;
    } else {
      await db()`INSERT INTO video_jobs (id,status,stage,video_title,script,settings,scenes,pipeline,post_id)
        VALUES (${id},'queued','queued',${videoTitle},${script},
        ${JSON.stringify(settings)}::jsonb,${JSON.stringify(scenes)}::jsonb,'{}'::jsonb,${postId})`;
    }
    if (sourceJobId) {
      await db()`UPDATE scene_generation_jobs
        SET pipeline_data=COALESCE(pipeline_data,'{}'::jsonb)||${JSON.stringify({videoJobId:id})}::jsonb,
          post_id=COALESCE(post_id,${postId}),
          updated_at=NOW()
        WHERE id=${sourceJobId}`;
    }
    const started = await startCloudflareWorkflow("/start-video", { jobId:id, postId });
    return NextResponse.json({ jobId:id, workflowId:started.workflowId, status:"queued" }, { status:202 });
  } catch (error) {
    if (id) {
      try {
        await db()`UPDATE video_jobs SET status='failed',stage='failed',error=${String(error.message||error)},updated_at=NOW() WHERE id=${id} AND status<>'cancelled'`;
      } catch (updateError) {
        console.error("Could not mark video job as failed:", updateError);
      }
    }
    if (sourceJobId && id) {
      try {
        await db()`UPDATE scene_generation_jobs
          SET pipeline_data=COALESCE(pipeline_data,'{}'::jsonb)-'videoJobId',updated_at=NOW()
          WHERE id=${sourceJobId} AND pipeline_data->>'videoJobId'=${id}`;
      } catch (cleanupError) {
        console.error("Could not clear failed video-job link:", cleanupError);
      }
    }
    return NextResponse.json({ error:error.message || "Could not start video workflow." }, { status:500 });
  }
}
