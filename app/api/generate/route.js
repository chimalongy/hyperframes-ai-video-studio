import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
import { getGroqSettings } from "@/lib/groq-settings";
import { normalizeScenePlan } from "@/lib/scene-plan";
import { normalizeVideoSettings } from "@/lib/video-settings";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(request) {
  let jobId;
  try {
    const body = await request.json();
    let script = typeof body.script === "string" ? body.script : "";
    let postId = null;
    let settings = normalizeVideoSettings(body.settings);
    if (body.postId !== undefined) {
      if (typeof body.postId !== "string") {
        return NextResponse.json({ error:"Post ID must be a string." }, { status:400 });
      }
      const posts = await db()`SELECT id,script,settings,deleting_at FROM posts WHERE id=${body.postId}`;
      if (!posts.length) return NextResponse.json({ error:"Post not found." }, { status:404 });
      if (posts[0].deleting_at) return NextResponse.json({ error:"This Post is being deleted and cannot start another workflow." }, { status:409 });
      postId = posts[0].id;
      script = posts[0].script;
      settings = normalizeVideoSettings(posts[0].settings);
    }
    if (script.trim().length < 80) return NextResponse.json({ error:"Paste a script with at least 80 characters." }, { status:400 });

    if (body.plan !== undefined) {
      let plan;
      try {
        plan = normalizeScenePlan(body.plan, settings);
      } catch (error) {
        return NextResponse.json({ error: error.message }, { status:400 });
      }
      jobId = crypto.randomUUID();
      const result = { ...plan, settings };
      const now = new Date().toISOString();
      const pipeline = {
        script_analysis: {
          status: "completed",
          label: "Scene plan provided manually",
          updatedAt: now,
          completedAt: now,
          manual: true
        }
      };
      const pipelineData = { settings, plan, scenes: plan.scenes, sceneCode: {} };
      await db()`INSERT INTO scene_generation_jobs
        (id,status,stage,script,result,pipeline,pipeline_data,post_id)
        VALUES (${jobId},'completed','completed',${script},${JSON.stringify(result)}::jsonb,
          ${JSON.stringify(pipeline)}::jsonb,${JSON.stringify(pipelineData)}::jsonb,${postId})`;
      return NextResponse.json({ jobId, status:"completed", result, manual:true }, { status:201 });
    }

    if (!(await getGroqSettings()).apiKey) return NextResponse.json({ error:"GROQ_API_KEY is not configured. Save it in the Settings page." }, { status:400 });
    jobId = crypto.randomUUID();
    await db()`INSERT INTO scene_generation_jobs (id,status,stage,script,pipeline,pipeline_data,post_id)
      VALUES (${jobId},'queued','queued',${script},'{}'::jsonb,${JSON.stringify({settings})}::jsonb,${postId})`;
    const started = await startCloudflareWorkflow("/start-scene", { jobId, settings, postId });
    return NextResponse.json({ jobId, workflowId:started.workflowId, status:"queued" }, { status:202 });
  } catch (error) {
    if (jobId) {
      try { await db()`UPDATE scene_generation_jobs SET status='failed',stage='failed',error=${String(error.message||error)},updated_at=NOW() WHERE id=${jobId} AND status<>'cancelled'`; } catch {}
    }
    return NextResponse.json({ error:error.message || "Could not start scene generation." }, { status:500 });
  }
}
