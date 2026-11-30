import { NextResponse } from "next/server";
import {
  buildAllSceneCodePrompt,
  buildGroqJsonRequest,
  buildSceneCodeBatchSchema,
  buildSceneCodePrompt,
  resolveSceneAudioDuration,
  sceneCodeSchema
} from "@/cloudflare/prompts.js";
import { db } from "@/lib/db";
import { getGroqSettings } from "@/lib/groq-settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function completeCode(code) {
  return code && ["html", "css", "javascript", "designNotes"]
    .every(field => typeof code[field] === "string" && code[field].trim());
}

function getTimedScenes(scenes, assets) {
  return scenes.map(scene => {
    const audio = assets.get(`${scene.id}:audio`);
    const transcript = assets.get(`${scene.id}:transcript`)?.metadata;
    const audioDuration = resolveSceneAudioDuration(audio?.metadata, transcript);
    if (!audio?.url || !audioDuration
      || typeof transcript?.text !== "string" || !transcript.text.trim()
      || !Array.isArray(transcript.segments) || !transcript.segments.length
      || !Array.isArray(transcript.words) || !transcript.words.length) {
      return { ...scene, timing: null };
    }
    return {
      ...scene,
      plannedDuration: Number(scene.duration) || audioDuration,
      duration: Math.max(Number(scene.duration) || audioDuration, audioDuration),
      timing: {
        audioDuration,
        transcript: {
          text: transcript.text,
          segments: transcript.segments,
          words: transcript.words
        }
      }
    };
  });
}

function validCodeInput(scene) {
  return Boolean(scene?.timing && Number.isFinite(scene.timing.audioDuration) && scene.timing.audioDuration > 0);
}

export async function GET(request, { params }) {
  try {
    const { id } = await params;
    const sceneId = new URL(request.url).searchParams.get("sceneId");
    const rows = await db()`SELECT id,settings,scenes FROM video_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({ error: "Video job not found." }, { status: 404 });

    const job = rows[0];
    const scenes = Array.isArray(job.scenes) ? job.scenes : [];
    if (!scenes.length) return NextResponse.json({ error: "The video job has no scenes." }, { status: 409 });
    const assetRows = await db()`SELECT scene_id,asset_type,url,metadata FROM video_job_assets
      WHERE job_id=${id} AND asset_type IN ('audio','transcript')`;
    const assets = new Map(assetRows.map(asset => [`${asset.scene_id}:${asset.asset_type}`, asset]));
    const timedScenes = getTimedScenes(scenes, assets);

    let prompt;
    let schema;
    if (sceneId) {
      const sceneIndex = timedScenes.findIndex(scene => scene.id === sceneId);
      if (sceneIndex < 0) return NextResponse.json({ error: "Scene not found in this video job." }, { status: 404 });
      if (!validCodeInput(timedScenes[sceneIndex])) {
        return NextResponse.json({ error: `Audio and transcript timings are not ready for ${sceneId}.` }, { status: 409 });
      }
      prompt = buildSceneCodePrompt({
        scene: timedScenes[sceneIndex],
        timing: timedScenes[sceneIndex].timing,
        settings: job.settings || {},
        creativeDirection: job.settings?.creativeDirection || "",
        previousSceneTitles: scenes.slice(0, sceneIndex).map(scene => scene.title)
      });
      schema = sceneCodeSchema;
    } else {
      const missing = timedScenes.find(scene => !validCodeInput(scene));
      if (missing) {
        return NextResponse.json({ error: `Audio and transcript timings are not ready for ${missing.id}.` }, { status: 409 });
      }
      prompt = buildAllSceneCodePrompt({
        scenes: timedScenes,
        settings: job.settings || {},
        creativeDirection: job.settings?.creativeDirection || ""
      });
      schema = buildSceneCodeBatchSchema(scenes);
    }

    const requestSettings = await getGroqSettings();
    return NextResponse.json({
      request: buildGroqJsonRequest(prompt, schema, requestSettings.model)
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not build timed scene-code request:", error);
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
    const rows = await db()`SELECT id,status,stage,pipeline,settings,scenes
      FROM video_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({ error: "Video job not found." }, { status: 404 });
    const job = rows[0];
    if (["running", "queued", "cancel_requested"].includes(job.status)) {
      return NextResponse.json({ error: "Wait until the current video workflow stops before saving manual scene code." }, { status: 409 });
    }

    const scenes = Array.isArray(job.scenes) ? job.scenes : [];
    if (!scenes.length) return NextResponse.json({ error: "The video job has no scenes." }, { status: 409 });
    const assetRows = await db()`SELECT scene_id,asset_type,url,metadata FROM video_job_assets
      WHERE job_id=${id} AND asset_type IN ('audio','transcript')`;
    const assets = new Map(assetRows.map(asset => [`${asset.scene_id}:${asset.asset_type}`, asset]));
    const timedScenes = getTimedScenes(scenes, assets);

    let codesToSave;
    if (codes !== undefined) {
      if (!codes || typeof codes !== "object" || Array.isArray(codes)) {
        return NextResponse.json({ error: "All-scene code must be a JSON object keyed by scene ID." }, { status: 400 });
      }
      const expectedIds = scenes.map(scene => scene.id);
      const missingIds = expectedIds.filter(idForScene => !Object.hasOwn(codes, idForScene));
      const unexpectedIds = Object.keys(codes).filter(idForScene => !expectedIds.includes(idForScene));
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
        return NextResponse.json({ error: "Scene not found in this video job." }, { status: 404 });
      }
      codesToSave = { [sceneId]: code };
    }

    const savedCodes = {};
    for (const [idForScene, sceneCode] of Object.entries(codesToSave)) {
      if (!validCodeInput(timedScenes.find(scene => scene.id === idForScene))) {
        return NextResponse.json({ error: `Audio and transcript timings are not ready for ${idForScene}.` }, { status: 409 });
      }
      if (!completeCode(sceneCode)) {
        return NextResponse.json({
          error: `Code for ${idForScene} must include non-empty html, css, javascript, and designNotes strings.`
        }, { status: 400 });
      }
      savedCodes[idForScene] = Object.fromEntries(
        ["html", "css", "javascript", "designNotes"].map(field => [field, sceneCode[field]])
      );
    }

    const updatedScenes = scenes.map(scene => savedCodes[scene.id]
      ? { ...scene, code: savedCodes[scene.id] }
      : scene);
    const allCodeSaved = updatedScenes.every(scene => completeCode(scene.code));
    const now = new Date().toISOString();
    const nextPipeline = { ...(job.pipeline || {}) };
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
      nextPipeline.scene_code = {
        ...(job.pipeline?.scene_code || {}),
        status: "completed",
        label: "All scene implementations saved",
        updatedAt: now,
        completedAt: now,
        sceneCount: scenes.length,
        manual: true
      };
      delete nextPipeline.scene_code.error;
    }

    await db()`UPDATE video_jobs SET scenes=${JSON.stringify(updatedScenes)}::jsonb,
      pipeline=${JSON.stringify(nextPipeline)}::jsonb,updated_at=NOW() WHERE id=${id}`;

    return NextResponse.json({ saved: true, sceneIds: Object.keys(savedCodes), allCodeSaved });
  } catch (error) {
    console.error("Could not save manual video scene code:", error);
    return NextResponse.json({ error: error.message || "Could not save manual scene code." }, { status: 500 });
  }
}
