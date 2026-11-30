import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";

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
  let restartingExisting = false;
  try {
    const body = await request.json();
    let script = body.script;
    let videoTitle = body.videoTitle || "Untitled video";
    let scenes = body.scenes;
    let settings = body.settings || {};

    if (body.sceneGenerationJobId) {
      if (typeof body.sceneGenerationJobId !== "string") {
        return NextResponse.json({ error:"Scene generation job ID must be a string." }, { status:400 });
      }
      sourceJobId = body.sceneGenerationJobId;
      const sourceRows = await db()`SELECT id,script,result,pipeline_data
        FROM scene_generation_jobs WHERE id=${sourceJobId}`;
      if (!sourceRows.length) return NextResponse.json({ error:"Scene generation job not found." }, { status:404 });

      sourceJob = sourceRows[0];
      const existingVideoId = sourceJob.pipeline_data?.videoJobId;
      if (existingVideoId) {
        const existingRows = await db()`SELECT id,status,workflow_id FROM video_jobs WHERE id=${existingVideoId}`;
        if (existingRows.length && existingRows[0].status !== "failed") {
          return NextResponse.json({
            jobId:existingRows[0].id,
            workflowId:existingRows[0].workflow_id,
            status:existingRows[0].status,
            reused:true
          }, { status:202 });
        }
        if (existingRows.length) {
          id = existingRows[0].id;
          restartingExisting = true;
        }
      }

      const plan = sourceJob.pipeline_data?.plan || sourceJob.result || {};
      const sourceScenes = Array.isArray(plan.scenes)
        ? plan.scenes
        : Array.isArray(sourceJob.pipeline_data?.scenes) ? sourceJob.pipeline_data.scenes : [];
      const codeMap = sourceJob.pipeline_data?.sceneCode || {};
      scenes = sourceScenes.map(scene => ({
        ...scene,
        code: codeMap[scene.id] || scene.code
      }));
      script = sourceJob.script;
      videoTitle = sourceJob.result?.videoTitle || plan.videoTitle || videoTitle;
      settings = sourceJob.result?.settings || sourceJob.pipeline_data?.settings || settings;
    }

    if (!script || !Array.isArray(scenes) || !scenes.length) {
      return NextResponse.json({ error:"Script and scenes are required." }, { status:400 });
    }
    const sceneWithoutCode = scenes.find(scene => !completeCode(scene.code));
    if (sceneWithoutCode) {
      return NextResponse.json({ error:`Scene ${sceneWithoutCode.id || "unknown"} is missing complete generated code.` }, { status:400 });
    }

    if (!id) id = crypto.randomUUID();
    if (restartingExisting) {
      await db()`UPDATE video_jobs SET status='queued',stage='queued',error=NULL,
        video_title=${videoTitle},script=${script},settings=${JSON.stringify(settings)}::jsonb,
        scenes=${JSON.stringify(scenes)}::jsonb,updated_at=NOW() WHERE id=${id}`;
    } else {
      await db()`INSERT INTO video_jobs (id,status,stage,video_title,script,settings,scenes,pipeline)
        VALUES (${id},'queued','queued',${videoTitle},${script},
        ${JSON.stringify(settings)}::jsonb,${JSON.stringify(scenes)}::jsonb,'{}'::jsonb)`;
    }
    if (sourceJobId) {
      await db()`UPDATE scene_generation_jobs
        SET pipeline_data=COALESCE(pipeline_data,'{}'::jsonb)||${JSON.stringify({videoJobId:id})}::jsonb,
          updated_at=NOW()
        WHERE id=${sourceJobId}`;
    }
    const started = await startCloudflareWorkflow("/start-video", { jobId:id });
    return NextResponse.json({ jobId:id, workflowId:started.workflowId, status:"queued" }, { status:202 });
  } catch (error) {
    if (id) {
      try {
        await db()`UPDATE video_jobs SET status='failed',stage='failed',error=${String(error.message||error)},updated_at=NOW() WHERE id=${id}`;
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
