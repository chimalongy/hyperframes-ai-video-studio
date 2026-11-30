import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
import { getGroqSettings } from "@/lib/groq-settings";
import { normalizeScenePlan } from "@/lib/scene-plan";

export const runtime = "nodejs";
export const maxDuration = 60;

function normalizeSettings(input = {}) {
  return {
    width:Number(input.width) === 1920 ? 1920 : 1080,
    height:Number(input.height) === 1080 ? 1080 : 1920,
    fps:[24,30,60].includes(Number(input.fps)) ? Number(input.fps) : 30,
    sceneSeconds:Math.min(12,Math.max(3,Number(input.sceneSeconds)||7)),
    style:String(input.style || "Dark premium technology documentary.")
  };
}

export async function POST(request) {
  let jobId;
  try {
    const body = await request.json();
    const script = typeof body.script === "string" ? body.script : "";
    if (script.trim().length < 80) return NextResponse.json({ error:"Paste a script with at least 80 characters." }, { status:400 });
    const settings = normalizeSettings(body.settings);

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
        (id,status,stage,script,result,pipeline,pipeline_data)
        VALUES (${jobId},'completed','completed',${script},${JSON.stringify(result)}::jsonb,
          ${JSON.stringify(pipeline)}::jsonb,${JSON.stringify(pipelineData)}::jsonb)`;
      return NextResponse.json({ jobId, status:"completed", result, manual:true }, { status:201 });
    }

    if (!(await getGroqSettings()).apiKey) return NextResponse.json({ error:"GROQ_API_KEY is not configured. Save it in the Settings page." }, { status:400 });
    jobId = crypto.randomUUID();
    await db()`INSERT INTO scene_generation_jobs (id,status,stage,script,pipeline,pipeline_data)
      VALUES (${jobId},'queued','queued',${script},'{}'::jsonb,${JSON.stringify({settings})}::jsonb)`;
    const started = await startCloudflareWorkflow("/start-scene", { jobId, settings });
    return NextResponse.json({ jobId, workflowId:started.workflowId, status:"queued" }, { status:202 });
  } catch (error) {
    if (jobId) {
      try { await db()`UPDATE scene_generation_jobs SET status='failed',stage='failed',error=${String(error.message||error)},updated_at=NOW() WHERE id=${jobId}`; } catch {}
    }
    return NextResponse.json({ error:error.message || "Could not start scene generation." }, { status:500 });
  }
}
