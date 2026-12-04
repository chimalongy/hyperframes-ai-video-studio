import { NextResponse } from "next/server";
import {
  buildAllSceneCodePrompt,
  buildLlmJsonRequest,
  buildSceneCodeBatchSchema,
  buildSceneCodePrompt,
  sceneCodeSchema
} from "@/cloudflare/prompts.js";
import { validateSceneCode } from "@/cloudflare/scene-validation.js";
import { db } from "@/lib/db";
import { getLlmSettings } from "@/lib/llm-settings";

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

    const rows = await db()`SELECT id,result,pipeline_data FROM scene_generation_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({ error: "Scene generation job not found." }, { status: 404 });

    const job = rows[0];
    const scenes = getScenes(job);
    if (!scenes.length) return NextResponse.json({ error: "The scene plan is not available yet." }, { status: 409 });

    const requestSettings = await getLlmSettings();
    const settings = job.pipeline_data?.settings || job.result?.settings || {};
    const plan = job.pipeline_data?.plan || job.result || {};
    let prompt;
    let schema;
    if (sceneId) {
      const sceneIndex = scenes.findIndex(scene => scene.id === sceneId);
      if (sceneIndex < 0) return NextResponse.json({ error: "Scene not found in this generation job." }, { status: 404 });
      prompt = buildSceneCodePrompt({
        scene: scenes[sceneIndex],
        settings,
        creativeDirection: plan.creativeDirection || "",
        previousSceneTitles: scenes.slice(0, sceneIndex).map(scene => scene.title)
      });
      schema = sceneCodeSchema;
    } else {
      prompt = buildAllSceneCodePrompt({ scenes, settings, creativeDirection: plan.creativeDirection || "" });
      schema = buildSceneCodeBatchSchema(scenes);
    }

    return NextResponse.json({
      request: buildLlmJsonRequest(prompt, schema, requestSettings.model)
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

    const { sceneId, code, codes } = body || {};
    const fields = ["html", "css", "javascript", "designNotes"];
    const rows = await db()`SELECT id,status,stage,pipeline,result,pipeline_data
      FROM scene_generation_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({ error: "Scene generation job not found." }, { status: 404 });

    const job = rows[0];
    const scenes = getScenes(job);
    if (!scenes.length) return NextResponse.json({ error: "The scene plan is not available yet." }, { status: 409 });

    let codesToSave;
    if (codes !== undefined) {
      if (!codes || typeof codes !== "object" || Array.isArray(codes)) {
        return NextResponse.json({ error: "All-scene code must be a JSON object keyed by scene ID." }, { status: 400 });
      }
      const expectedIds = scenes.map(scene => scene.id);
      const missingIds = expectedIds.filter(id => !Object.hasOwn(codes, id));
      const unexpectedIds = Object.keys(codes).filter(id => !expectedIds.includes(id));
      if (missingIds.length || unexpectedIds.length) {
        const details = [
          missingIds.length ? `Missing scenes: ${missingIds.join(", ")}.` : "",
          unexpectedIds.length ? `Unknown scenes: ${unexpectedIds.join(", ")}.` : ""
        ].filter(Boolean).join(" ");
        return NextResponse.json({ error: `Provide code for every planned scene. ${details}` }, { status: 400 });
      }
      codesToSave = codes;
    } else {
      if (typeof sceneId !== "string" || !sceneId.trim()) {
        return NextResponse.json({ error: "Scene ID is required." }, { status: 400 });
      }
      if (!scenes.some(scene => scene.id === sceneId)) {
        return NextResponse.json({ error: "Scene not found in this generation job." }, { status: 404 });
      }
      codesToSave = { [sceneId]: code };
    }

    const savedCodes = {};
    for (const [idForScene, sceneCode] of Object.entries(codesToSave)) {
      if (!sceneCode || typeof sceneCode !== "object" || Array.isArray(sceneCode)
        || fields.some(field => typeof sceneCode[field] !== "string" || !sceneCode[field].trim())) {
        return NextResponse.json({
          error: `Code for ${idForScene} must include non-empty html, css, javascript, and designNotes strings.`
        }, { status: 400 });
      }
      const validation = validateSceneCode(sceneCode, idForScene);
      if (!validation.ok) {
        return NextResponse.json({
          error: `Code for ${idForScene} failed validation: ${validation.error}`
        }, { status: 400 });
      }
      savedCodes[idForScene] = Object.fromEntries(fields.map(field => [field, sceneCode[field]]));
    }

    const sceneCodeRunning = job.status === "running"
      && (job.stage === "scene_code"
        || job.stage?.startsWith("scene_code_")
        || Object.entries(job.pipeline || {}).some(([key, step]) => key.startsWith("scene_code_") && step?.status === "running"));
    const selectedSceneRunning = Object.keys(savedCodes).some(idForScene => job.pipeline?.[`scene_code_${idForScene}`]?.status === "running");
    if (sceneCodeRunning || selectedSceneRunning) {
      return NextResponse.json({ error: "Scene code generation is in progress. Try saving again when it finishes." }, { status: 409 });
    }

    const pipelineData = job.pipeline_data || {};
    const codeMap = { ...(pipelineData.sceneCode || {}) };
    for (const scene of scenes) {
      if (scene.code && !codeMap[scene.id]) codeMap[scene.id] = scene.code;
    }
    Object.assign(codeMap, savedCodes);
    const updatedScenes = scenes.map(scene => {
      const sceneCode = codeMap[scene.id] || scene.code;
      return sceneCode ? { ...scene, code: sceneCode } : scene;
    });
    const allCodeSaved = scenes.every(scene => codeMap[scene.id]);
    const now = new Date().toISOString();
    const nextPipeline = {
      ...(job.pipeline || {})
    };
    for (const idForScene of Object.keys(savedCodes)) {
      const scene = scenes.find(item => item.id === idForScene);
      nextPipeline[`scene_code_${idForScene}`] = {
        status: "completed",
        label: `Generate code: ${scene?.title || idForScene}`,
        updatedAt: now,
        completedAt: now,
        manual: true
      };
    }

    if (allCodeSaved) {
      const completedCodeStage = {
        ...(job.pipeline?.scene_code || {}),
        status: "completed",
        label: "All scene implementations generated",
        updatedAt: now,
        completedAt: now,
        sceneCount: scenes.length
      };
      delete completedCodeStage.error;
      nextPipeline.scene_code = {
        ...completedCodeStage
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
    delete nextPipelineData.videoJobId;

    await db()`UPDATE scene_generation_jobs SET
      pipeline=${JSON.stringify(nextPipeline)}::jsonb,
      pipeline_data=${JSON.stringify(nextPipelineData)}::jsonb,
      result=${JSON.stringify(nextResult)}::jsonb,
      status=CASE WHEN ${allCodeSaved}::boolean THEN 'completed' ELSE status END,
      stage=CASE WHEN ${allCodeSaved}::boolean THEN 'completed' ELSE stage END,
      error=CASE WHEN ${allCodeSaved}::boolean THEN NULL ELSE error END,
      updated_at=NOW()
      WHERE id=${id}`;

    return NextResponse.json({
      saved: true,
      sceneIds: Object.keys(savedCodes),
      allCodeSaved
    });
  } catch (error) {
    console.error("Could not save manual scene code:", error);
    return NextResponse.json({ error: error.message || "Could not save manual scene code." }, { status: 500 });
  }
}
