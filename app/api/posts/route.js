import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
import { getGroqSettings } from "@/lib/groq-settings";
import { normalizeVideoSettings } from "@/lib/video-settings";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  try {
    const posts = await db()`
      SELECT
        post.id,
        post.title,
        CHAR_LENGTH(post.script)::int AS script_characters,
        post.created_at,
        GREATEST(
          post.updated_at,
          COALESCE(scene_job.updated_at, post.updated_at),
          COALESCE(video_job.updated_at, post.updated_at)
        ) AS updated_at,
        scene_job.id AS scene_job_id,
        scene_job.status AS scene_status,
        scene_job.stage AS scene_stage,
        scene_job.error AS scene_error,
        video_job.id AS video_job_id,
        video_job.status AS video_status,
        video_job.stage AS video_stage,
        video_job.error AS video_error
      FROM posts AS post
      LEFT JOIN LATERAL (
        SELECT id, status, stage, error, updated_at
        FROM scene_generation_jobs
        WHERE post_id = post.id
        ORDER BY created_at DESC
        LIMIT 1
      ) AS scene_job ON TRUE
      LEFT JOIN LATERAL (
        SELECT id, status, stage, error, updated_at
        FROM video_jobs
        WHERE post_id = post.id
        ORDER BY created_at DESC
        LIMIT 1
      ) AS video_job ON TRUE
      ORDER BY GREATEST(
        post.updated_at,
        COALESCE(scene_job.updated_at, post.updated_at),
        COALESCE(video_job.updated_at, post.updated_at)
      ) DESC`;

    return NextResponse.json({ posts }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load Posts:", error);
    return NextResponse.json({ error: error.message || "Could not load Posts." }, { status: 500 });
  }
}

export async function POST(request) {
  let postId;
  let sceneJobId;
  try {
    const body = await request.json();
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const script = typeof body.script === "string" ? body.script : "";
    if (!title || title.length > 160) {
      return NextResponse.json({ error: "Enter a Post title between 1 and 160 characters." }, { status: 400 });
    }
    if (script.trim().length < 80) {
      return NextResponse.json({ error: "Paste a script with at least 80 characters." }, { status: 400 });
    }
    if (!(await getGroqSettings()).apiKey) {
      return NextResponse.json({ error: "GROQ_API_KEY is not configured. Save it in the Settings page." }, { status: 400 });
    }

    const settings = normalizeVideoSettings(body.settings);
    postId = crypto.randomUUID();
    sceneJobId = crypto.randomUUID();

    const created = await db()`
      WITH new_post AS (
        INSERT INTO posts (id, title, script, settings)
        VALUES (${postId}, ${title}, ${script}, ${JSON.stringify(settings)}::jsonb)
        RETURNING id, script, settings
      ),
      new_scene_job AS (
        INSERT INTO scene_generation_jobs
          (id, status, stage, script, post_id, pipeline, pipeline_data)
        SELECT
          ${sceneJobId}, 'queued', 'queued', new_post.script, new_post.id,
          '{}'::jsonb, jsonb_build_object('settings', new_post.settings)
        FROM new_post
        RETURNING id, post_id
      )
      SELECT new_post.id AS post_id, new_scene_job.id AS scene_job_id
      FROM new_post
      JOIN new_scene_job ON new_scene_job.post_id = new_post.id`;

    if (!created.length) throw new Error("Post and scene planning job were not created.");

    try {
      const started = await startCloudflareWorkflow("/start-scene", { jobId: sceneJobId, settings, postId });
      return NextResponse.json({
        postId,
        sceneJobId,
        workflowId: started.workflowId,
        status: "queued"
      }, { status: 202 });
    } catch (error) {
      await db()`UPDATE scene_generation_jobs
        SET status='failed',stage='failed',error=${String(error.message || error)},updated_at=NOW()
        WHERE id=${sceneJobId} AND status<>'cancelled'`;
      console.error("Post was saved but scene planning could not start:", error);
      return NextResponse.json({
        error: error.message || "Post was saved, but scene planning could not start.",
        postId,
        sceneJobId
      }, { status: 502 });
    }
  } catch (error) {
    console.error("Could not create Post:", error);
    return NextResponse.json({
      error: error.message || "Could not create Post.",
      ...(postId ? { postId } : {}),
      ...(sceneJobId ? { sceneJobId } : {})
    }, { status: 500 });
  }
}
