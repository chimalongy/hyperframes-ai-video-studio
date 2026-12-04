import { WorkflowEntrypoint } from "cloudflare:workers";
import { neon } from "@neondatabase/serverless";
import {
  buildLlmJsonRequest,
  buildSceneCodePrompt,
  buildSceneCodeRepairPrompt,
  buildScenePlanPrompt,
  resolveSceneAudioDuration,
  scenePlanSchema,
  sceneCodeSchema
} from "./prompts.js";
import { validateSceneCode } from "./scene-validation.js";

const STAGE_ORDER = {
  scene: ["script_analysis"],
  video: ["kokoro_audio", "whisper_transcription", "scene_code", "modal_submission", "modal_render", "finalize"]
};

function database(env) {
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is not configured on the Cloudflare Worker.");
  return neon(env.DATABASE_URL);
}
function response(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
}
function required(value, name) {
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}
function hasCompleteSceneCode(code) {
  return code && ["html","css","javascript","designNotes"]
    .every(field => typeof code[field] === "string" && code[field].trim());
}
function extractSceneRepairError(job, sceneId, fallbackError = null) {
  const sceneCodeError = job.pipeline?.[`scene_code_${sceneId}`]?.error;
  if (typeof sceneCodeError === "string" && sceneCodeError.trim()) {
    return sceneCodeError.trim().slice(0, 3000);
  }
  const candidates = [job.pipeline?.modal_render?.error, job.error, fallbackError]
    .filter(value => typeof value === "string" && value.trim());
  const indexMatch = String(sceneId || "").match(/(\d+)$/);
  const compPattern = indexMatch ? `composition-${indexMatch[1].padStart(3, "0")}` : null;
  for (const candidate of candidates) {
    if (candidate.includes(sceneId) || (compPattern && candidate.includes(compPattern))) {
      return candidate.trim().slice(0, 3000);
    }
  }
  return null;
}
function findScenesNeedingRepair(scenes, errorText = null) {
  const candidateText = typeof errorText === "string" ? errorText : "";
  const isScriptRenderError = /sub_timeline_script_failure|Browser:PAGEERROR|ReferenceError|SyntaxError|TypeError|hyperframes-composition/i.test(candidateText);
  return scenes.filter((scene, index) => {
    if (!hasCompleteSceneCode(scene.code) || !validateSceneCode(scene.code, scene.id).ok) {
      return true;
    }
    if (!isScriptRenderError) return false;
    const compPattern = `composition-${String(index + 1).padStart(3, "0")}`;
    return candidateText.includes(scene.id) || candidateText.includes(compPattern);
  });
}
function enrichScenesWithAssets(scenes, assets) {
  return scenes.map(scene => {
    const audio = assets.get(`${scene.id}:audio`);
    const transcript = assets.get(`${scene.id}:transcript`)?.metadata || {};
    if (!audio?.url) throw new Error(`Audio is missing for ${scene.id}.`);
    const audioDuration = sceneAudioDuration(audio, transcript);
    return {
      ...scene,
      audio:{url:audio.url,r2Key:audio.storage_key || null,duration:audioDuration},
      transcript
    };
  });
}
async function runSceneCodeBatch(step, env, sql, event, id, job, scenes, assets, scenesToGenerate, { config, previousError = null, roundTag = "" } = {}) {
  if (!scenesToGenerate.length) return scenes;
  required(env.LLM_API_URL, "LLM_API_URL");
  required(env.MODAL_PROXY_TOKEN_ID, "MODAL_PROXY_TOKEN_ID");
  required(env.MODAL_PROXY_TOKEN_SECRET, "MODAL_PROXY_TOKEN_SECRET");

  await step.do(`spawn-timed-scene-code-workers${roundTag}`, async () => {
    const instances = scenesToGenerate.map(scene => {
      const audio = assets.get(`${scene.id}:audio`);
      const transcript = assets.get(`${scene.id}:transcript`)?.metadata;
      const audioDuration = sceneAudioDuration(audio, transcript);
      if (!audio?.url) throw new Error(`Audio is missing for ${scene.id}; run Kokoro audio first.`);
      if (!audioDuration) {
        throw new Error(`Audio duration could not be read from Kokoro metadata or Whisper timings for ${scene.id}.`);
      }
      if (!transcript || typeof transcript.text !== "string" || !transcript.text.trim()
        || !Array.isArray(transcript.segments) || !transcript.segments.length
        || !Array.isArray(transcript.words) || !transcript.words.length) {
        throw new Error(`A complete Whisper transcript is missing for ${scene.id}.`);
      }
      const plannedDuration = Number(scene.duration) || audioDuration;
      const existingCode = hasCompleteSceneCode(scene.code) ? scene.code : null;
      const validationError = existingCode ? (() => {
        const check = validateSceneCode(existingCode, scene.id);
        return check.ok ? null : check.error;
      })() : null;
      const repairError = extractSceneRepairError(job, scene.id, previousError) || validationError;
      const { code: _omitCode, ...scenePlanOnly } = scene;
      return {
        id:`${event.instanceId}-code-${scene.id}${roundTag}`.slice(0,100),
        params:{
          kind:"scene_code_child", targetKind:"video", jobId:id, parentWorkflowId:event.instanceId,
          config,
          scene:{...scenePlanOnly, plannedDuration, duration:Math.max(plannedDuration,audioDuration)},
          timing:{audioDuration,transcript}, settings:job.settings || {},
          creativeDirection:job.settings?.creativeDirection || "",
          previousSceneTitles:scenes.slice(0,scenes.indexOf(scene)).map(item=>item.title),
          ...(existingCode && repairError ? { existingCode, repairError } : {})
        }
      };
    });
    if (!instances.length) return { count:0 };
    const batch = await env.FRAMEFORGE_WORKFLOW.createBatch({ instances });
    const fatal = batch.errors.filter(error=>error.code!==10405);
    if (fatal.length) throw new Error(`Could not start scene code workers: ${fatal.map(error=>error.message).join("; ")}`);
    return { count:instances.length };
  });
  for (const scene of scenesToGenerate) {
    const result = await step.waitForEvent(`wait-code-${scene.id}${roundTag}`, {
      type:`scene-code-${scene.id}`,
      timeout:"2 hours"
    });
    if (result.payload?.status !== "completed") {
      throw new Error(result.payload?.error || `Scene code generation failed for ${scene.id}.`);
    }
  }
  const saved = await sql`SELECT scenes FROM video_jobs WHERE id=${id}`;
  const updatedScenes = Array.isArray(saved[0]?.scenes) ? saved[0].scenes : [];
  const invalidScene = updatedScenes.find(scene => !hasCompleteSceneCode(scene.code) || !validateSceneCode(scene.code, scene.id).ok);
  if (invalidScene) {
    const check = validateSceneCode(invalidScene.code, invalidScene.id);
    throw new Error(`Scene code for ${invalidScene.id} is incomplete or invalid: ${check.error || "missing code"}.`);
  }
  return updatedScenes;
}
function responseErrorMessage(data, raw) {
  for (const value of [data?.detail, data?.error, data?.message]) {
    if (typeof value === "string" && value.trim()) return value.trim().slice(0, 1200);
    if (value && typeof value === "object") {
      const message = value.message || value.error?.message || value.detail?.message;
      if (typeof message === "string" && message.trim()) {
        const code = typeof value.code === "string" ? ` (${value.code})` : "";
        const failedGeneration = typeof value.failed_generation === "string"
          ? ` Failed generation: ${value.failed_generation.slice(0, 400)}`
          : "";
        return `${message.trim()}${code}${failedGeneration}`.slice(0, 1200);
      }
      return JSON.stringify(value).slice(0, 1200);
    }
  }
  return raw.slice(0, 1200);
}
async function jsonRequest(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) }
  });
  const raw = await res.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = { error: raw.slice(0, 1200) }; }
  if (!res.ok) {
    const error = new Error(`${url} returned ${res.status}: ${responseErrorMessage(data, raw)}`);
    const providerError = data?.error && typeof data.error === "object" ? data.error : data;
    error.code = providerError?.code;
    throw error;
  }
  return data;
}
function llmEndpoint(rawUrl) {
  const base = required(rawUrl, "LLM_API_URL")
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/v1\/chat\/completions$/i, "");
  return `${base}/v1/chat/completions`;
}
function redactSecrets(message, secrets) {
  let safe = String(message || "");
  for (const secret of secrets) {
    if (!secret) continue;
    safe = safe.replaceAll(secret, "[redacted]").replaceAll(encodeURIComponent(secret), "[redacted]");
  }
  return safe;
}
function parseLlmJsonText(rawText, finishReason) {
  const text = String(rawText || "").trim();
  const candidates = [text];
  const fenceStripped = text.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  if (fenceStripped && fenceStripped !== text) candidates.push(fenceStripped);
  const firstBrace = fenceStripped.indexOf("{");
  const lastBrace = fenceStripped.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(fenceStripped.slice(firstBrace, lastBrace + 1));
  }
  for (const candidate of candidates) {
    try { return JSON.parse(candidate); } catch {}
  }
  const suffix = finishReason === "length" ? " (response truncated: finish_reason=length)" : "";
  const error = new Error(`LLM returned invalid JSON${suffix}.`);
  error.code = "invalid_json";
  throw error;
}
async function llmJson(env, prompt, schema) {
  const url = llmEndpoint(env.LLM_API_URL);
  const tokenId = required(env.MODAL_PROXY_TOKEN_ID, "MODAL_PROXY_TOKEN_ID");
  const tokenSecret = required(env.MODAL_PROXY_TOKEN_SECRET, "MODAL_PROXY_TOKEN_SECRET");
  const bearerToken = `${tokenId}.${tokenSecret}`;
  const payload = buildLlmJsonRequest(prompt, schema, env.LLM_MODEL);

  let result;
  try {
    try {
      result = await jsonRequest(url, {
        method: "POST",
        headers: { authorization: `Bearer ${bearerToken}` },
        body: JSON.stringify(payload)
      });
    } catch (firstError) {
      const msg = String(firstError.message || firstError);
      if (/returned (400|422):/i.test(msg) && /response_format/i.test(msg)) {
        const { response_format: _ignored, ...fallbackPayload } = payload;
        result = await jsonRequest(url, {
          method: "POST",
          headers: { authorization: `Bearer ${bearerToken}` },
          body: JSON.stringify(fallbackPayload)
        });
      } else {
        throw firstError;
      }
    }
  } catch (error) {
    const safeError = new Error(redactSecrets(error.message || error, [bearerToken, tokenId, tokenSecret]));
    safeError.code = error.code;
    throw safeError;
  }

  const choice = result.choices?.[0];
  return parseLlmJsonText(choice?.message?.content || "", choice?.finish_reason);
}
async function markStep(env, kind, id, key, state, extra = {}) {
  const sql = database(env);
  const table = kind === "scene" ? "scene_generation_jobs" : "video_jobs";
  const entry = { status: state, updatedAt: new Date().toISOString(), ...extra };
  if (kind === "scene") {
    await sql`UPDATE scene_generation_jobs SET pipeline=COALESCE(pipeline,'{}'::jsonb)||${JSON.stringify({[key]:entry})}::jsonb,stage=${key},status=${state === "failed" ? "failed" : state === "completed" ? "running" : "running"},updated_at=NOW() WHERE id=${id}`;
  } else {
    await sql`UPDATE video_jobs SET pipeline=COALESCE(pipeline,'{}'::jsonb)||${JSON.stringify({[key]:entry})}::jsonb,stage=${key},status=${state === "failed" ? "failed" : state === "completed" ? "running" : "running"},updated_at=NOW() WHERE id=${id}`;
  }
}
async function stepRun(step, env, kind, id, key, label, fn, retries = { limit: 2, delay: "10 seconds", backoff: "exponential" }) {
  await markStep(env, kind, id, key, "running", { label, startedAt: new Date().toISOString() });
  try {
    const value = await step.do(key, { retries }, fn);
    await markStep(env, kind, id, key, "completed", { label, completedAt: new Date().toISOString() });
    return value;
  } catch (error) {
    await markStep(env, kind, id, key, "failed", { label, error: String(error.message || error) });
    throw error;
  }
}

async function saveAsset(sql, { jobId, sceneId, assetType, url = null, storageKey = null, metadata = {} }) {
  const updated = await sql`UPDATE video_job_assets SET url=${url},storage_key=${storageKey},metadata=${JSON.stringify(metadata)}::jsonb
    WHERE job_id=${jobId} AND scene_id IS NOT DISTINCT FROM ${sceneId} AND asset_type=${assetType} RETURNING id`;
  if (!updated.length) await sql`INSERT INTO video_job_assets(job_id,scene_id,asset_type,url,storage_key,metadata)
    VALUES (${jobId},${sceneId},${assetType},${url},${storageKey},${JSON.stringify(metadata)}::jsonb)`;
}
async function loadAssets(sql, jobId) {
  const rows = await sql`SELECT scene_id,asset_type,url,storage_key,metadata FROM video_job_assets WHERE job_id=${jobId}`;
  return new Map(rows.map(row => [`${row.scene_id || ""}:${row.asset_type}`, row]));
}
function sceneAudioDuration(audio, transcript) {
  return resolveSceneAudioDuration(audio?.metadata, transcript);
}
function credentials(env) {
  return {
    account_id: required(env.R2_ACCOUNT_ID, "R2_ACCOUNT_ID"),
    access_key_id: required(env.R2_ACCESS_KEY_ID, "R2_ACCESS_KEY_ID"),
    secret_access_key: required(env.R2_SECRET_ACCESS_KEY, "R2_SECRET_ACCESS_KEY"),
    bucket: env.R2_BUCKET || "hyperframes-ai-video-studio",
    public_url: required(env.R2_PUBLIC_URL, "R2_PUBLIC_URL")
  };
}

async function notifyParent(env, parentWorkflowId, type, payload) {
  if (!parentWorkflowId) return;
  try {
    const parent = await env.FRAMEFORGE_WORKFLOW.get(parentWorkflowId);
    await parent.sendEvent({ type, payload });
  } catch (error) {
    console.error("Could not notify parent Workflow", String(error.message || error));
  }
}

export class FrameForgeWorkflow extends WorkflowEntrypoint {
  async run(event, step) {
    const p = event.payload;
    // All application configuration is passed in the workflow payload from the Next.js app environment.
    // The only platform binding used here is FRAMEFORGE_WORKFLOW.
    const env = Object.assign({}, p.config || {}, { FRAMEFORGE_WORKFLOW: this.env.FRAMEFORGE_WORKFLOW });
    const sql = database(env);
    const kind = p.kind;
    const id = p.jobId;

    if (kind === "scene_code_child") {
      const childKey = `scene_code_${p.scene.id}`;
      const targetKind = p.targetKind || "scene";
      try {
        await stepRun(step, env, targetKind, id, childKey, `Generate code: ${p.scene.title}`, async () => {
          const promptArgs = {
            scene: p.scene,
            settings: p.settings,
            creativeDirection: p.creativeDirection || "",
            previousSceneTitles: p.previousSceneTitles || [],
            timing: p.timing
          };
          let code = null;
          let validation = { ok: false, error: "Code generation did not run." };
          let prompt = (p.existingCode && p.repairError)
            ? buildSceneCodeRepairPrompt({ ...promptArgs, existingCode: p.existingCode, error: p.repairError })
            : buildSceneCodePrompt(promptArgs);
          for (let attempt = 1; attempt <= 3; attempt++) {
            code = await llmJson(env, prompt, sceneCodeSchema);
            validation = validateSceneCode(code, p.scene.id);
            if (validation.ok) break;
            if (attempt < 3) {
              prompt = buildSceneCodeRepairPrompt({
                ...promptArgs,
                existingCode: code,
                error: validation.error
              });
            }
          }
          if (!validation.ok) {
            throw new Error(`Invalid scene code for ${p.scene.title}: ${validation.error}`);
          }
          if (targetKind === "video") {
            await sql`UPDATE video_jobs AS job
              SET scenes=(
                SELECT jsonb_agg(
                  CASE WHEN item.scene->>'id'=${p.scene.id}
                    THEN item.scene||jsonb_build_object('code',${JSON.stringify(code)}::jsonb)
                    ELSE item.scene
                  END ORDER BY item.ordinality
                )
                FROM jsonb_array_elements(job.scenes) WITH ORDINALITY AS item(scene,ordinality)
              )
              WHERE job.id=${id}`;
          } else {
            const codeJson = JSON.stringify({ [p.scene.id]: code });
            await sql`UPDATE scene_generation_jobs
              SET pipeline_data=jsonb_set(COALESCE(pipeline_data,'{}'::jsonb),'{sceneCode}',
                COALESCE(pipeline_data->'sceneCode','{}'::jsonb)||${codeJson}::jsonb,true)
              WHERE id=${id}`;
          }
          return { sceneId:p.scene.id };
        }, { limit: 0, delay: "10 seconds" });
        await notifyParent(env, p.parentWorkflowId, `scene-code-${p.scene.id}`, { sceneId:p.scene.id, status:"completed" });
        return { sceneId:p.scene.id, status:"completed" };
      } catch (error) {
        await markStep(env, targetKind, id, childKey, "failed", { error:String(error.message || error) });
        await notifyParent(env, p.parentWorkflowId, `scene-code-${p.scene.id}`, { sceneId:p.scene.id, status:"failed", error:String(error.message || error) });
        throw error;
      }
    }

    if (kind === "transcript_child") {
      const childKey = `whisper_transcription_${p.sceneId}`;
      try {
        await stepRun(step, env, "video", id, childKey, `Transcribe: ${p.sceneId}`, async () => {
          const whisper = required(env.WHISPER_API_URL, "WHISPER_API_URL")
            .replace(/\/+$/, "")
            .replace(/\/transcribe$/i, "");
          const raw = await jsonRequest(whisper, {
            method:"POST",
            body:JSON.stringify({ url:p.audio.url, language:p.language || env.WHISPER_LANGUAGE || "en" })
          });
          if (!raw || typeof raw !== "object" || typeof raw.text !== "string" ||
            !Array.isArray(raw.segments) || !Array.isArray(raw.words)) {
            const detail = raw && typeof raw === "object" &&
              typeof raw.error === "string" && raw.error.trim() ? ` ${raw.error.trim()}` : "";
            throw new Error(`Whisper returned an incomplete transcript response.${detail}`);
          }
          if (!raw.text.trim() || !raw.segments.length || !raw.words.length) {
            throw new Error("Whisper returned no usable timed words for this scene.");
          }
          const duration = resolveSceneAudioDuration(null, { duration: raw.duration });
          const transcript = { text:raw.text, words:raw.words, segments:raw.segments, duration };
          await saveAsset(sql, { jobId:id, sceneId:p.sceneId, assetType:"transcript", metadata:transcript });
          if (duration) {
            await sql`UPDATE video_job_assets
              SET metadata=COALESCE(metadata,'{}'::jsonb)||${JSON.stringify({duration})}::jsonb
              WHERE job_id=${id} AND scene_id=${p.sceneId} AND asset_type='audio'`;
          }
          return { sceneId:p.sceneId, wordCount:transcript.words.length };
        });
        await notifyParent(env, p.parentWorkflowId, `transcript-${p.sceneId}`, { sceneId:p.sceneId, status:"completed" });
        return { sceneId:p.sceneId, status:"completed" };
      } catch (error) {
        await markStep(env, "video", id, childKey, "failed", { error:String(error.message || error) });
        await notifyParent(env, p.parentWorkflowId, `transcript-${p.sceneId}`, { sceneId:p.sceneId, status:"failed", error:String(error.message || error) });
        throw error;
      }
    }

    const startAt = p.startAt || (kind === "scene" ? "script_analysis" : "kokoro_audio");
    const order = STAGE_ORDER[kind];
    if (!order || !id || !order.includes(startAt)) throw new Error("Invalid workflow payload.");
    const shouldRun = key => order.indexOf(key) >= order.indexOf(startAt);
    let currentStage = startAt;

    try {
      if (kind === "scene") {
        const rows = await sql`SELECT id,script,result,pipeline_data FROM scene_generation_jobs WHERE id=${id}`;
        if (!rows.length) throw new Error(`Scene generation job ${id} not found.`);
        const job = rows[0];
        required(env.LLM_API_URL, "LLM_API_URL");
        required(env.MODAL_PROXY_TOKEN_ID, "MODAL_PROXY_TOKEN_ID");
        required(env.MODAL_PROXY_TOKEN_SECRET, "MODAL_PROXY_TOKEN_SECRET");
        const settings = p.settings || job.pipeline_data?.settings || {};
        let plan = job.pipeline_data?.plan || null;

        if (shouldRun("script_analysis")) {
          currentStage = "script_analysis";
          plan = await stepRun(step, env, kind, id, "script_analysis", `${env.LLM_MODEL || "LLM"} script analysis`, async () => {
            const generated = await llmJson(env, buildScenePlanPrompt(job.script, settings), scenePlanSchema);
            if (!Array.isArray(generated.scenes) || !generated.scenes.length || generated.scenes.length > 40) {
              throw new Error("LLM must return between 1 and 40 scenes.");
            }
            generated.scenes = generated.scenes.map((scene, i) => ({
              ...scene, id:`scene-${String(i + 1).padStart(2,"0")}`,
              duration:Math.min(20,Math.max(3,Number(scene.duration)||settings.sceneSeconds||7))
            }));
            await sql`UPDATE scene_generation_jobs SET pipeline_data=COALESCE(pipeline_data,'{}'::jsonb)||${JSON.stringify({plan:generated,settings,sceneCode:{}})}::jsonb WHERE id=${id}`;
            return generated;
          });
        }
        if (!plan) {
          const fresh = await sql`SELECT pipeline_data FROM scene_generation_jobs WHERE id=${id}`;
          plan = fresh[0]?.pipeline_data?.plan;
        }
        if (!plan) throw new Error("Scene plan is missing. Retry script analysis first.");

        const result = {
          videoTitle:plan.videoTitle || "Untitled video",
          creativeDirection:plan.creativeDirection || "",
          settings,
          scenes:plan.scenes
        };
        await sql`UPDATE scene_generation_jobs SET result=${JSON.stringify(result)}::jsonb,
          pipeline_data=COALESCE(pipeline_data,'{}'::jsonb)||${JSON.stringify({scenes:plan.scenes})}::jsonb
          WHERE id=${id}`;
        await sql`UPDATE scene_generation_jobs SET status='completed',stage='completed',error=NULL,updated_at=NOW() WHERE id=${id}`;
        return { jobId:id, scenes:plan.scenes.length, status:"completed" };
      }

      const jobs = await sql`SELECT * FROM video_jobs WHERE id=${id}`;
      if (!jobs.length) throw new Error(`Video job ${id} not found.`);
      const job = jobs[0];
      let scenes = Array.isArray(job.scenes) ? job.scenes : [];
      if (!scenes.length) throw new Error("The video job has no scenes.");
      const creds = credentials(env);
      let assets = await loadAssets(sql, id);

      if (shouldRun("kokoro_audio")) {
        currentStage = "kokoro_audio";
        await markStep(env, kind, id, "kokoro_audio", "running", {
          label: "Generate narration with Kokoro",
          startedAt: new Date().toISOString()
        });
        assets = await loadAssets(sql, id);
        const missing = [];
        for (let i=0;i<scenes.length;i++) {
          if (!assets.get(`${scenes[i].id}:audio`)?.url) {
            missing.push({ scene:scenes[i], sceneIndex:i+1 });
          }
        }
        if (!missing.length) {
          await markStep(env, kind, id, "kokoro_audio", "completed", {
            label: "All scene narration audio ready",
            reused: scenes.length,
            completedAt: new Date().toISOString()
          });
        } else {
          const base = required(env.KOKORO_API_URL,"KOKORO_API_URL").replace(/\/+$/,"");
          const speed = Number(env.KOKORO_SPEED);
          const outcomes = await Promise.allSettled(
            missing.map(({ scene, sceneIndex }) =>
              step.do(
                `kokoro-audio-${scene.id}`,
                { retries: { limit: 2, delay: "10 seconds", backoff: "exponential" } },
                async () => {
                  const existingRows = await sql`SELECT url FROM video_job_assets
                    WHERE job_id=${id} AND scene_id=${scene.id} AND asset_type='audio' AND url IS NOT NULL LIMIT 1`;
                  if (existingRows.length && existingRows[0].url) {
                    return { sceneId:scene.id, reused:true, url:existingRows[0].url };
                  }

                  const result = await jsonRequest(`${base}/bulk-generate`, {
                    method:"POST",
                    body:JSON.stringify({
                      voice:env.KOKORO_VOICE || "af_heart",
                      speed:Number.isFinite(speed) && speed > 0 ? speed : 1,
                      channel_slug:"frameforge",
                      topic_slug:id,
                      job_id:id,
                      database_url:env.DATABASE_URL,
                      scenes:[{
                        scene_index:sceneIndex,
                        scene_id:scene.id,
                        text:scene.narration,
                        audio_text:scene.narration
                      }],
                      r2_credentials:{...creds,bucket_name:creds.bucket}
                    })
                  });
                  if (!Array.isArray(result.audios) || !result.audios.length) {
                    const keys = result && typeof result === "object" ? Object.keys(result).join(", ") : "";
                    const detail = typeof result?.error === "string" ? ` ${result.error}` : "";
                    throw new Error(`Kokoro response did not include audio for ${scene.id}${keys ? ` (response keys: ${keys})` : ""}.${detail}`);
                  }
                  const audio = result.audios.find(item => item.scene_id === scene.id || Number(item.scene_index) === sceneIndex) || result.audios[0];
                  if (!audio?.success || !audio?.public_url) {
                    const detail = typeof audio?.error === "string" && audio.error.trim() ? `: ${audio.error.trim()}` : "";
                    throw new Error(`Kokoro audio failed for ${scene.id}${detail}.`);
                  }
                  await saveAsset(sql, {
                    jobId:id,
                    sceneId:scene.id,
                    assetType:"audio",
                    url:audio.public_url,
                    storageKey:audio.r2_key || null,
                    metadata:{duration:audio.duration ?? null,size_bytes:audio.size_bytes ?? null}
                  });
                  return { sceneId:scene.id, url:audio.public_url };
                }
              )
            )
          );
          const failed = outcomes.filter(item => item.status === "rejected");
          if (failed.length) {
            const firstError = failed[0].reason?.message || String(failed[0].reason);
            throw new Error(failed.length === 1
              ? firstError
              : `${failed.length} scenes failed Kokoro audio generation. First error: ${firstError}`);
          }
          await markStep(env, kind, id, "kokoro_audio", "completed", {
            label: "All scene narration audio generated",
            generated: missing.length,
            reused: scenes.length - missing.length,
            completedAt: new Date().toISOString()
          });
        }
      }

      if (shouldRun("whisper_transcription")) {
        currentStage = "whisper_transcription";
        await markStep(env, kind, id, "whisper_transcription", "running", { label:"Transcribe each scene with Whisper" });
        assets = await loadAssets(sql,id);
        const missing = scenes.filter(scene => !assets.get(`${scene.id}:transcript`)?.metadata?.text);
        await step.do("spawn-whisper-workers", async () => {
          const instances = missing.map(scene => {
            const audio = assets.get(`${scene.id}:audio`);
            if (!audio?.url) throw new Error(`Audio is missing for ${scene.id}; run Kokoro audio first.`);
            return {
              id:`${event.instanceId}-whisper-${scene.id}`.slice(0,100),
              params:{kind:"transcript_child",jobId:id,sceneId:scene.id,audio:{url:audio.url},
                language:env.WHISPER_LANGUAGE || "en",parentWorkflowId:event.instanceId,config:p.config}
            };
          });
          if (!instances.length) return { count:0 };
          const batch = await env.FRAMEFORGE_WORKFLOW.createBatch({ instances });
          const fatal = batch.errors.filter(error=>error.code!==10405);
          if (fatal.length) throw new Error(`Could not start transcription workers: ${fatal.map(error=>error.message).join("; ")}`);
          return { count:instances.length };
        });
        for (const scene of missing) {
          const result = await step.waitForEvent(`wait-transcript-${scene.id}`, {
            type:`transcript-${scene.id}`,
            timeout:"2 hours"
          });
          if (result.payload?.status !== "completed") {
            throw new Error(result.payload?.error || `Whisper transcription failed for ${scene.id}.`);
          }
        }
        await markStep(env, kind, id, "whisper_transcription", "completed", {
          label:"All scene transcripts generated", sceneCount:scenes.length
        });
      }

      assets = await loadAssets(sql,id);
      if (shouldRun("scene_code")) {
        currentStage = "scene_code";
        await markStep(env, kind, id, "scene_code", "running", {
          label:"Generate scene code using narration timings"
        });
        const scenesToGenerate = p.sceneId
          ? scenes.filter(scene => scene.id === p.sceneId)
          : scenes.filter(scene => !hasCompleteSceneCode(scene.code) || !validateSceneCode(scene.code, scene.id).ok);
        if (p.sceneId && !scenesToGenerate.length) throw new Error(`Scene ${p.sceneId} was not found in this video job.`);
        scenes = await runSceneCodeBatch(step, env, sql, event, id, job, scenes, assets, scenesToGenerate, {
          config:p.config,
          previousError:p.previousError
        });
        await markStep(env, kind, id, "scene_code", "completed", {
          label:"Scene code generated with narration timings", sceneCount:scenes.length
        });
      }

      if (shouldRun("modal_submission") || startAt === "modal_render") {
        const preRenderRepairError = p.previousError || job.pipeline?.modal_render?.error || job.error || null;
        const brokenBeforeRender = findScenesNeedingRepair(scenes, preRenderRepairError);
        if (brokenBeforeRender.length) {
          currentStage = "scene_code";
          await markStep(env, kind, id, "scene_code", "running", {
            label:`Repairing scene code for ${brokenBeforeRender.map(item => item.id).join(", ")}`
          });
          scenes = await runSceneCodeBatch(step, env, sql, event, id, job, scenes, assets, brokenBeforeRender, {
            config:p.config,
            previousError:preRenderRepairError,
            roundTag:"-pre-render"
          });
          await markStep(env, kind, id, "scene_code", "completed", {
            label:"Repaired scene code before rendering", sceneCount:scenes.length
          });
        }
      }

      let enriched = enrichScenesWithAssets(scenes, assets);
      const submitRender = async (stepKey) => {
        const url = required(env.MODAL_RENDER_API_URL,"MODAL_RENDER_API_URL").replace(/\/$/,"");
        const callbackUrl = `${required(p.workerPublicUrl,"worker public URL").replace(/\/$/,"")}/modal-callback`;
        return step.do(stepKey, { retries:{ limit:2, delay:"10 seconds", backoff:"exponential" } }, async () => {
          const accepted = await jsonRequest(`${url}/render`, {
            method:"POST",
            headers:{},
            body:JSON.stringify({
              jobId:id, database_url:env.DATABASE_URL, settings:job.settings || {},
              scenes:enriched, r2_credentials:creds,
              workflow_id:event.instanceId, callback_url:callbackUrl
            })
          });
          if (accepted.status === "completed") {
            return { completedResult:accepted.result || null };
          }
          return { accepted:true };
        });
      };

      let submission = null;
      if (shouldRun("modal_submission") || startAt === "modal_render") {
        currentStage = "modal_submission";
        await markStep(env, kind, id, "modal_submission", "running", {
          label:"Submit render to Modal",
          startedAt:new Date().toISOString()
        });
        submission = await submitRender("modal_submission");
        await markStep(env, kind, id, "modal_submission", "completed", {
          label:"Submit render to Modal",
          completedAt:new Date().toISOString()
        });
      }

      if (shouldRun("modal_render")) {
        currentStage = "modal_render";
        const MAX_RENDER_REPAIR_ROUNDS = 2;
        let finalResult = submission?.completedResult || null;

        for (let repairRound = 0; repairRound <= MAX_RENDER_REPAIR_ROUNDS; repairRound++) {
          await markStep(env, kind, id, "modal_render", "running", { label:"Waiting for Modal rendering and assembly" });
          if (finalResult?.finalUrl) break;

          let renderJobCompleted = false;
          let failedRenderError = null;
          const roundSuffix = repairRound === 0 ? "" : `-r${repairRound}`;

          for (let attempt = 0; attempt < 130; attempt++) {
            const renderJob = await step.do(`check-modal-render${roundSuffix}-${attempt}`, {
              retries:{ limit:3, delay:"5 seconds", backoff:"exponential" }
            }, async () => {
              const rows = await sql`SELECT status,stage,result,error FROM video_jobs WHERE id=${id}`;
              return rows[0] || null;
            });
            if (!renderJob) throw new Error(`Video job ${id} was not found while waiting for Modal.`);
            if (renderJob.status === "failed") {
              failedRenderError = renderJob.error || `Modal rendering failed during ${renderJob.stage || "rendering"}.`;
              break;
            }
            if (renderJob.status === "cancelled") {
              return { jobId:id, status:"cancelled" };
            }
            if (renderJob.status === "completed") {
              finalResult = renderJob.result;
              renderJobCompleted = true;
              break;
            }
            if (attempt < 129) await step.sleep(`wait-modal-render${roundSuffix}-${attempt}`, "30 seconds");
          }

          if (renderJobCompleted) break;
          if (!failedRenderError) throw new Error("Modal render job did not finish within 65 minutes.");

          const brokenScenes = repairRound < MAX_RENDER_REPAIR_ROUNDS
            ? findScenesNeedingRepair(scenes, failedRenderError)
            : [];
          if (!brokenScenes.length) {
            throw new Error(failedRenderError);
          }

          currentStage = "scene_code";
          await markStep(env, kind, id, "scene_code", "running", {
            label:`Auto-repairing scene code after render error (${brokenScenes.map(item => item.id).join(", ")})`
          });
          scenes = await runSceneCodeBatch(step, env, sql, event, id, job, scenes, assets, brokenScenes, {
            config:p.config,
            previousError:failedRenderError,
            roundTag:`-repair-${repairRound}`
          });
          await markStep(env, kind, id, "scene_code", "completed", {
            label:"Repaired scene code from render error", sceneCount:scenes.length
          });
          enriched = enrichScenesWithAssets(scenes, assets);

          await sql`UPDATE video_jobs SET status='running',stage='modal_submission',error=NULL,modal_call_id=NULL,updated_at=NOW() WHERE id=${id}`;
          currentStage = "modal_submission";
          submission = await submitRender(`modal_submission-repair-${repairRound}`);
          finalResult = submission?.completedResult || null;
          currentStage = "modal_render";
        }

        if (!finalResult?.finalUrl) throw new Error("Modal did not return a final video URL.");
        await markStep(env, kind, id, "modal_render", "completed", {
          label:"Modal rendering and assembly completed", finalUrl:finalResult.finalUrl
        });
        await sql`UPDATE video_jobs SET result=${JSON.stringify(finalResult)}::jsonb WHERE id=${id}`;
      }

      if (shouldRun("finalize")) {
        currentStage = "finalize";
        await stepRun(step, env, kind, id, "finalize", "Finalize video job", async () => {
          const current = await sql`SELECT result FROM video_jobs WHERE id=${id}`;
          if (!current[0]?.result?.finalUrl) throw new Error("Modal final video URL is not available.");
          await sql`UPDATE video_jobs SET status='completed',stage='completed',error=NULL,
            progress=${JSON.stringify({completedScenes:scenes.length,totalScenes:scenes.length,percentage:100})}::jsonb,
            updated_at=NOW() WHERE id=${id}`;
          return { finalUrl:current[0].result.finalUrl };
        });
      }
      return { jobId:id, status:"completed" };
    } catch (error) {
      if (kind === "video") {
        const current = await sql`SELECT status FROM video_jobs WHERE id=${id}`;
        if (["cancel_requested","cancelled"].includes(current[0]?.status)) {
          return { jobId:id, status:"cancelled" };
        }
      }
      const message = String(error.message || error);
      await markStep(env, kind, id, currentStage, "failed", { error:message });
      if (kind === "scene") await sql`UPDATE scene_generation_jobs SET status='failed',stage=${currentStage},error=${message},updated_at=NOW() WHERE id=${id}`;
      else await sql`UPDATE video_jobs SET status='failed',stage=${currentStage},error=${message},updated_at=NOW() WHERE id=${id}`;
      throw error;
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") return response({ ok:true, service:"frameforge-cloudflare-workflows" });
    try {
      if (request.method === "POST" && url.pathname === "/cancel-post") {
        const body = await request.json();
        const postId = required(body.postId, "postId");
        if (!body.config || typeof body.config !== "object" || Array.isArray(body.config)) {
          return response({ error:"Application database configuration was not supplied." }, 400);
        }
        const runtimeEnv = Object.assign({}, env, body.config);
        const sql = database(runtimeEnv);
        const posts = await sql`SELECT id FROM posts WHERE id=${postId} AND deleting_at IS NOT NULL`;
        if (!posts.length) return response({ error:"Post deletion was not requested or the Post was not found." }, 409);

        const [sceneJobs, videoJobs] = await Promise.all([
          sql`SELECT id,status,stage,workflow_id FROM scene_generation_jobs WHERE post_id=${postId}`,
          sql`SELECT id,status,stage,workflow_id FROM video_jobs WHERE post_id=${postId}`
        ]);
        for (const [kind, jobs] of [["scene", sceneJobs], ["video", videoJobs]]) {
          for (const job of jobs) {
            const active = ["queued","running","cancel_requested"].includes(job.status);
            if (!active && !job.workflow_id) continue;
            if (job.workflow_id) {
              const instance = await env.FRAMEFORGE_WORKFLOW.get(job.workflow_id);
              const instanceStatus = await instance.status();
              if (["queued","running","paused","waiting","waitingForPause"].includes(instanceStatus.status)) {
                await instance.terminate();
              } else if (instanceStatus.status === "unknown") {
                throw new Error(`Could not confirm Workflow state for ${kind} job ${job.id}.`);
              }
            }
            const stage = job.stage || (kind === "scene" ? "script_analysis" : "kokoro_audio");
            const pipeline = JSON.stringify({
              [stage]: {
                status:"cancelled",
                label:"Cancelled because its Post is being deleted",
                updatedAt:new Date().toISOString()
              }
            });
            if (active && kind === "scene") {
              await sql`UPDATE scene_generation_jobs SET status='cancelled',stage='cancelled',error=NULL,
                pipeline=COALESCE(pipeline,'{}'::jsonb)||${pipeline}::jsonb,updated_at=NOW()
                WHERE id=${job.id} AND status IN ('queued','running','cancel_requested')`;
            } else if (active) {
              await sql`UPDATE video_jobs SET status='cancelled',stage='cancelled',error=NULL,
                pipeline=COALESCE(pipeline,'{}'::jsonb)||${pipeline}::jsonb,updated_at=NOW()
                WHERE id=${job.id} AND status IN ('queued','running','cancel_requested')`;
            }
          }
        }
        return response({ postId, cancelledJobs:sceneJobs.length+videoJobs.length });
      }
      if (request.method === "POST" && url.pathname === "/cancel-video") {
        const body = await request.json();
        const jobId = required(body.jobId, "jobId");
        if (!body.config || typeof body.config !== "object" || Array.isArray(body.config)) {
          return response({ error:"Application database configuration was not supplied." }, 400);
        }
        const runtimeEnv = Object.assign({}, env, body.config);
        const sql = database(runtimeEnv);
        const rows = await sql`SELECT status,workflow_id FROM video_jobs WHERE id=${jobId}`;
        if (!rows.length) return response({ error:"Video job not found." }, 404);
        if (rows[0].status === "completed") {
          return response({ jobId, status:"completed" }, 409);
        }

        const canceledPipeline = JSON.stringify({
          modal_render:{ status:"cancelled", label:"Render cancelled by user", updatedAt:new Date().toISOString() }
        });
        if (rows[0].workflow_id) {
          const instance = await env.FRAMEFORGE_WORKFLOW.get(rows[0].workflow_id);
          const instanceStatus = await instance.status();
          if (["queued","running","paused","waiting","waitingForPause"].includes(instanceStatus.status)) {
            await instance.terminate();
          } else if (instanceStatus.status === "unknown") {
            throw new Error("Could not confirm the Cloudflare Workflow state while cancelling.");
          }
        }
        await sql`UPDATE video_jobs SET status='cancelled',stage='modal_render',
          error=NULL,pipeline=COALESCE(pipeline,'{}'::jsonb)||${canceledPipeline}::jsonb,updated_at=NOW()
          WHERE id=${jobId} AND status<>'completed'`;
        return response({ jobId, status:"cancelled" });
      }
      if (request.method === "POST" && url.pathname === "/modal-callback") {
        const body = await request.json();
        const workflowId = required(body.workflowId, "workflowId");
        const instance = await env.FRAMEFORGE_WORKFLOW.get(workflowId);
        await instance.sendEvent({
          type:"modal-render-complete",
          payload:{ status:body.status, result:body.result || null, error:body.error || null }
        });
        return response({ accepted:true, workflowId });
      }
      if (request.method === "POST" && ["/start-scene","/start-video","/retry"].includes(url.pathname)) {
        const body = await request.json();
        const kind = url.pathname === "/start-scene" ? "scene" : url.pathname === "/start-video" ? "video" : body.kind;
        const jobId = required(body.jobId, "jobId");
        const startAt = body.startAt || (kind === "scene" ? "script_analysis" : "kokoro_audio");
        const allowed = STAGE_ORDER[kind];
        if (!allowed || !allowed.includes(startAt)) return response({ error:"Invalid workflow kind or start stage." }, 400);
        const instanceId = `${kind}-${jobId}-${crypto.randomUUID().slice(0,8)}`.slice(0,100);
        if (!body.config || typeof body.config !== "object") return response({ error:"Application environment configuration was not supplied." }, 400);
        const runtimeEnv = Object.assign({}, env, body.config);
        const sql = database(runtimeEnv);
        const jobRows = kind === "scene"
          ? await sql`SELECT post_id FROM scene_generation_jobs WHERE id=${jobId}`
          : await sql`SELECT post_id FROM video_jobs WHERE id=${jobId}`;
        if (!jobRows.length) return response({ error:"Workflow job not found." }, 404);
        if (jobRows[0].post_id) {
          const posts = await sql`SELECT deleting_at FROM posts WHERE id=${jobRows[0].post_id}`;
          if (!posts.length || posts[0].deleting_at) {
            return response({ error:"This Post is being deleted and cannot start another workflow." }, 409);
          }
        }
        const instance = await env.FRAMEFORGE_WORKFLOW.create({
          id: instanceId,
          params: { ...body, kind, jobId, startAt, workerPublicUrl:url.origin }
        });
        const updated = kind === "scene"
          ? await sql`UPDATE scene_generation_jobs AS job SET workflow_id=${instance.id},updated_at=NOW()
              WHERE job.id=${jobId} AND job.status<>'cancelled'
                AND (job.post_id IS NULL OR EXISTS (SELECT 1 FROM posts AS post WHERE post.id=job.post_id AND post.deleting_at IS NULL))
              RETURNING id`
          : await sql`UPDATE video_jobs AS job SET workflow_id=${instance.id},updated_at=NOW()
              WHERE job.id=${jobId} AND job.status<>'cancelled'
                AND (job.post_id IS NULL OR EXISTS (SELECT 1 FROM posts AS post WHERE post.id=job.post_id AND post.deleting_at IS NULL))
              RETURNING id`;
        if (!updated.length) {
          await instance.terminate();
          return response({ error:"The Post is being deleted or the job was cancelled." }, 409);
        }
        return response({ workflowId:instance.id, jobId, status:"queued" }, 202);
      }
      if (request.method === "GET" && url.pathname.startsWith("/status/")) {
        const id = decodeURIComponent(url.pathname.split("/").pop());
        const instance = await env.FRAMEFORGE_WORKFLOW.get(id);
        return response(await instance.status());
      }
      return response({ error:"Not found" }, 404);
    } catch (error) {
      return response({ error:String(error.message || error) }, 500);
    }
  }
};
