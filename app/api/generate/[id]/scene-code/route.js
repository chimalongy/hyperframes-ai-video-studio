import { NextResponse } from "next/server";
import { buildGroqJsonRequest, buildSceneCodePrompt, sceneCodeSchema } from "@/cloudflare/prompts.js";
import { db } from "@/lib/db";
import { getGroqSettings } from "@/lib/groq-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getScenes(job) {
  const scenes = job.pipeline_data?.plan?.scenes || job.result?.scenes || job.pipeline_data?.scenes;
  return Array.isArray(scenes) ? scenes : [];
}

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const sceneId = new URL(request.url).searchParams.get("sceneId");
    if (!sceneId) return NextResponse.json({ error: "Scene ID is required." }, { status: 400 });

    const rows = await db()`SELECT id,result,pipeline_data FROM scene_generation_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({ error: "Scene generation job not found." }, { status: 404 });

    const job = rows[0];
    const scenes = getScenes(job);
    const sceneIndex = scenes.findIndex(scene => scene.id === sceneId);
    if (sceneIndex < 0) return NextResponse.json({ error: "Scene not found in this generation job." }, { status: 404 });

    const requestSettings = await getGroqSettings();
    const settings = job.pipeline_data?.settings || job.result?.settings || {};
    const plan = job.pipeline_data?.plan || job.result || {};
    const prompt = buildSceneCodePrompt({
      scene: scenes[sceneIndex],
      settings,
      creativeDirection: plan.creativeDirection || "",
      previousSceneTitles: scenes.slice(0, sceneIndex).map(scene => scene.title)
    });
    return NextResponse.json({
      request: buildGroqJsonRequest(prompt, sceneCodeSchema, requestSettings.model)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not build scene-code request:", error);
    return NextResponse.json({ error: error.message || "Could not build scene-code request." }, { status: 500 });
  }
}

export async function POST(request, { params }) {
  try {
    const { id } = await params;
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Request body must be valid JSON." }, { status: 400 });
    }

    const { sceneId, code } = body || {};
    if (typeof sceneId !== "string" || !sceneId.trim()) {
      return NextResponse.json({ error: "Scene ID is required." }, { status: 400 });
    }
    if (!code || typeof code !== "object" || Array.isArray(code)) {
      return NextResponse.json({ error: "Scene code must be a JSON object." }, { status: 400 });
    }

    const fields = ["html", "css", "javascript", "designNotes"];
    if (fields.some(field => typeof code[field] !== "string" || !code[field].trim())) {
      return NextResponse.json({
        error: "Scene code must include non-empty html, css, javascript, and designNotes strings."
      }, { status: 400 });
    }

    const rows = await db()`SELECT id,status,stage,pipeline,result,pipeline_data
      FROM scene_generation_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({ error: "Scene generation job not found." }, { status: 404 });

    const job = rows[0];
    const scenes = getScenes(job);
    const sceneIndex = scenes.findIndex(scene => scene.id === sceneId);
    if (sceneIndex < 0) return NextResponse.json({ error: "Scene not found in this generation job." }, { status: 404 });

    const pipelineKey = `scene_code_${sceneId}`;
    const sceneCodeRunning = job.status === "running"
      && (job.stage === "scene_code"
        || job.stage?.startsWith("scene_code_")
        || Object.entries(job.pipeline || {}).some(([key, step]) => key.startsWith("scene_code_") && step?.status === "running"));
    if (sceneCodeRunning
      || job.pipeline?.[pipelineKey]?.status === "running") {
      return NextResponse.json({ error: "Scene code generation is in progress. Try saving again when it finishes." }, { status: 409 });
    }

    const savedCode = Object.fromEntries(fields.map(field => [field, code[field]]));
    const pipelineData = job.pipeline_data || {};
    const codeMap = { ...(pipelineData.sceneCode || {}) };
    for (const scene of scenes) {
      if (scene.code && !codeMap[scene.id]) codeMap[scene.id] = scene.code;
    }
    codeMap[sceneId] = savedCode;
    const updatedScenes = scenes.map(scene => {
      const sceneCode = scene.id === sceneId ? savedCode : codeMap[scene.id] || scene.code;
      return sceneCode ? { ...scene, code: sceneCode } : scene;
    });
    const allCodeSaved = scenes.every(scene => codeMap[scene.id]);
    const now = new Date().toISOString();
    const nextPipeline = {
      ...(job.pipeline || {}),
      [pipelineKey]: {
        status: "completed",
        label: `Generate code: ${scenes[sceneIndex].title || sceneId}`,
        updatedAt: now,
        completedAt: now,
        manual: true
      }
    };

    if (allCodeSaved) {
      nextPipeline.scene_code = {
        ...(job.pipeline?.scene_code || {}),
        status: "completed",
        label: "All scene implementations generated",
        updatedAt: now,
        completedAt: now,
        sceneCount: scenes.length
      };
    }

    const nextResult = {
      ...(job.result || {}),
      videoTitle: job.result?.videoTitle || job.pipeline_data?.plan?.videoTitle || "Untitled video",
      creativeDirection: job.result?.creativeDirection || job.pipeline_data?.plan?.creativeDirection || "",
      settings: job.result?.settings || pipelineData.settings || {},
      scenes: updatedScenes
    };
    const nextPipelineData = {
      ...pipelineData,
      sceneCode: codeMap,
      scenes: updatedScenes
    };

    await db()`UPDATE scene_generation_jobs SET
      pipeline=${JSON.stringify(nextPipeline)}::jsonb,
      pipeline_data=${JSON.stringify(nextPipelineData)}::jsonb,
      result=${JSON.stringify(nextResult)}::jsonb,
      status=CASE WHEN ${allCodeSaved}::boolean THEN 'completed' ELSE status END,
      stage=CASE WHEN ${allCodeSaved}::boolean THEN 'completed' ELSE stage END,
      error=CASE WHEN ${allCodeSaved}::boolean THEN NULL ELSE error END,
      updated_at=NOW()
      WHERE id=${id}`;

    return NextResponse.json({ saved: true, sceneId, allCodeSaved });
  } catch (error) {
    console.error("Could not save manual scene code:", error);
    return NextResponse.json({ error: error.message || "Could not save manual scene code." }, { status: 500 });
  }
}
