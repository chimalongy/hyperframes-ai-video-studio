import { task, logger } from "@trigger.dev/sdk";
import { neon } from "@neondatabase/serverless";

const sql = () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing in Trigger.dev environment.");
  return neon(process.env.DATABASE_URL);
};

const required = name => {
  if (!process.env[name]) throw new Error(`${name} is not configured.`);
  return process.env[name];
};

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "content-type": "application/json", ...(options.headers || {}) }
  });
  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { error: text.slice(0, 1000) }; }
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}: ${data.detail || data.error || text.slice(0, 500)}`);
  }
  return data;
}

async function saveAsset(database, { jobId, sceneId, assetType, url = null, storageKey = null, metadata = {} }) {
  const updated = await database`
    UPDATE video_job_assets
    SET url=${url}, storage_key=${storageKey}, metadata=${JSON.stringify(metadata)}::jsonb
    WHERE job_id=${jobId}
      AND scene_id IS NOT DISTINCT FROM ${sceneId}
      AND asset_type=${assetType}
    RETURNING id
  `;
  if (!updated.length) {
    await database`
      INSERT INTO video_job_assets(job_id,scene_id,asset_type,url,storage_key,metadata)
      VALUES (${jobId},${sceneId},${assetType},${url},${storageKey},${JSON.stringify(metadata)}::jsonb)
    `;
  }
}

const sleep = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));

export const generateVideo = task({
  id: "generate-video",
  maxDuration: 3600,
  retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 5000, maxTimeoutInMs: 60000 },
  run: async ({ jobId }) => {
    const database = sql();
    const rows = await database`SELECT * FROM video_jobs WHERE id=${jobId}`;
    if (!rows.length) throw new Error(`Job ${jobId} not found`);
    const job = rows[0];
    const scenes = Array.isArray(job.scenes) ? job.scenes : [];
    if (!scenes.length) throw new Error("The video job has no generated scenes.");

    const update = async (stage, status = "running", progress = {}) => database`
      UPDATE video_jobs
      SET stage=${stage}, status=${status}, progress=${JSON.stringify(progress)}::jsonb, updated_at=NOW()
      WHERE id=${jobId}
    `;

    try {
      const credentials = {
        account_id: required("R2_ACCOUNT_ID"),
        access_key_id: required("R2_ACCESS_KEY_ID"),
        secret_access_key: required("R2_SECRET_ACCESS_KEY"),
        bucket: process.env.R2_BUCKET || "hyperframes-ai-video-studio",
        public_url: required("R2_PUBLIC_URL")
      };

      // Reuse successful audio assets on Trigger.dev retries. Only missing scene
      // audio is sent to the existing Kokoro deployment.
      await update("checking_audio", "running", { completed: 0, total: scenes.length });
      const existingRows = await database`
        SELECT scene_id, asset_type, url, storage_key, metadata
        FROM video_job_assets WHERE job_id=${jobId}
      `;
      const existing = new Map(existingRows.map(row => [`${row.scene_id || ""}:${row.asset_type}`, row]));
      const audioByIndex = new Map();
      const missingAudio = [];
      for (let index = 0; index < scenes.length; index++) {
        const scene = scenes[index];
        const stored = existing.get(`${scene.id}:audio`);
        if (stored?.url) {
          audioByIndex.set(index + 1, {
            success: true,
            public_url: stored.url,
            r2_key: stored.storage_key,
            duration: stored.metadata?.duration,
            size_bytes: stored.metadata?.size_bytes
          });
        } else {
          missingAudio.push({ scene_index: index + 1, text: scene.narration, audio_text: scene.narration });
        }
      }

      if (missingAudio.length) {
        const kokoro = required("KOKORO_API_URL").replace(/\/$/, "");
        const audioResponse = await requestJson(`${kokoro}/bulk-generate`, {
          method: "POST",
          body: JSON.stringify({
            voice: process.env.KOKORO_VOICE || "af_heart",
            speed: Number(process.env.KOKORO_SPEED || 1),
            channel_slug: "frameforge",
            topic_slug: jobId,
            scenes: missingAudio,
            r2_credentials: credentials
          })
        });
        if (!audioResponse.success || !Array.isArray(audioResponse.audios)) {
          throw new Error("Kokoro did not return successful scene audio.");
        }
        for (const audio of audioResponse.audios) audioByIndex.set(Number(audio.scene_index), audio);
      }

      await update("transcribing", "running", { completed: 0, total: scenes.length });
      const whisper = required("WHISPER_API_URL").replace(/\/$/, "");
      const enriched = [];

      for (let index = 0; index < scenes.length; index++) {
        const scene = scenes[index];
        const audio = audioByIndex.get(index + 1);
        if (!audio?.success || !audio.public_url) throw new Error(`Audio missing for scene ${index + 1}`);

        await saveAsset(database, {
          jobId,
          sceneId: scene.id,
          assetType: "audio",
          url: audio.public_url,
          storageKey: audio.r2_key || null,
          metadata: { duration: audio.duration ?? null, size_bytes: audio.size_bytes ?? null }
        });

        let transcript;
        const storedTranscript = existing.get(`${scene.id}:transcript`);
        if (storedTranscript?.metadata?.text) {
          transcript = storedTranscript.metadata;
        } else {
          transcript = await requestJson(`${whisper}/transcribe`, {
            method: "POST",
            body: JSON.stringify({ url: audio.public_url, language: process.env.WHISPER_LANGUAGE || "en" })
          });
          transcript = {
            text: transcript.text || "",
            words: transcript.words || [],
            segments: transcript.segments || []
          };
        }

        await saveAsset(database, {
          jobId,
          sceneId: scene.id,
          assetType: "transcript",
          metadata: transcript
        });

        enriched.push({
          ...scene,
          audio: { url: audio.public_url, r2Key: audio.r2_key || null, duration: audio.duration || null },
          transcript
        });
        await update("transcribing", "running", { completed: index + 1, total: scenes.length });
      }

      // HyperFrames and FFmpeg now run exclusively in the dedicated Modal app.
      // DATABASE_URL is passed as a parameter in the render payload, avoiding secrets in Modal.
      const rendererUrl = required("MODAL_RENDER_API_URL").replace(/\/$/, "");
      const rendererToken = process.env.MODAL_RENDER_API_TOKEN;
      const authHeaders = rendererToken ? { authorization: `Bearer ${rendererToken}` } : {};
      await update("submitting_modal_render", "running", { completedScenes: 0, totalScenes: scenes.length });

      await requestJson(`${rendererUrl}/render`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          jobId,
          database_url: process.env.DATABASE_URL,
          settings: job.settings || {},
          scenes: enriched,
          r2_credentials: credentials
        })
      });

      const deadline = Date.now() + 55 * 60 * 1000;
      let renderResult = null;
      while (Date.now() < deadline) {
        const statusUrl = `${rendererUrl}/status/${encodeURIComponent(jobId)}?database_url=${encodeURIComponent(process.env.DATABASE_URL)}`;
        const status = await requestJson(statusUrl, {
          method: "GET",
          headers: authHeaders
        });

        if (status.status === "completed" && status.result?.finalUrl) {
          renderResult = status.result;
          break;
        }
        if (status.status === "failed") {
          throw new Error(status.error || "Modal video rendering failed.");
        }

        if (status.stage) {
          await update(status.stage, "running", status.progress || {});
        }
        await sleep(10000);
      }

      if (!renderResult) throw new Error("Timed out while waiting for the Modal rendering service.");

      await update("completed", "completed", {
        completedScenes: scenes.length,
        totalScenes: scenes.length,
        percentage: 100
      });
      logger.info("Video rendered and uploaded by Modal", {
        jobId,
        totalScenes: scenes.length,
        finalUrl: renderResult.finalUrl
      });
      return { jobId, ...renderResult };
    } catch (error) {
      await database`
        UPDATE video_jobs
        SET status='failed', stage='failed', error=${String(error.message || error)}, updated_at=NOW()
        WHERE id=${jobId}
      `;
      logger.error("Video generation failed", { jobId, error: String(error) });
      throw error;
    }
  }
});
