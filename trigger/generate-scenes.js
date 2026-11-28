import { task, logger } from "@trigger.dev/sdk";
import { neon } from "@neondatabase/serverless";
import { generateJson } from "../lib/gemini.js";
import { buildScenePlanPrompt, buildSceneCodePrompt } from "../lib/prompts.js";

const database = () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing in Trigger.dev environment.");
  return neon(process.env.DATABASE_URL);
};

const planSchema = {
  type: "OBJECT",
  properties: {
    videoTitle: { type: "STRING" },
    creativeDirection: { type: "STRING" },
    scenes: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "STRING" },
          title: { type: "STRING" },
          narration: { type: "STRING" },
          visualDescription: { type: "STRING" },
          animationPlan: { type: "STRING" },
          duration: { type: "NUMBER" },
          transitionOut: { type: "STRING" }
        },
        required: ["id", "title", "narration", "visualDescription", "animationPlan", "duration", "transitionOut"]
      }
    }
  },
  required: ["videoTitle", "creativeDirection", "scenes"]
};

const codeSchema = {
  type: "OBJECT",
  properties: {
    html: { type: "STRING" },
    css: { type: "STRING" },
    javascript: { type: "STRING" },
    designNotes: { type: "STRING" }
  },
  required: ["html", "css", "javascript", "designNotes"]
};

const requiredCodeFields = ["html", "css", "javascript"];

async function mapWithLimit(items, limit, mapper) {
  const output = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      output[index] = await mapper(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return output;
}

async function generateCompleteSceneCode({ apiKey, prompt, scene }) {
  let missingFields = requiredCodeFields;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const retryPrompt = attempt === 1
      ? prompt
      : `${prompt}\n\nYour previous response left these required field(s) missing or empty: ${missingFields.join(", ")}. Return a complete implementation with non-empty HTML, CSS, and JavaScript. Keep the implementation focused and concise.`;
    const code = await generateJson({ apiKey, prompt: retryPrompt, schema: codeSchema });
    missingFields = requiredCodeFields.filter(field =>
      !code || typeof code[field] !== "string" || !code[field].trim()
    );

    if (missingFields.length === 0) return code;
    logger.warn("Gemini returned incomplete scene code", {
      sceneId: scene.id,
      attempt,
      missingFields
    });
  }

  throw new Error(
    `Gemini returned incomplete code for ${scene.title}; missing or empty fields: ${missingFields.join(", ")}.`
  );
}

export const generateScenes = task({
  id: "generate-scenes",
  maxDuration: 3600,
  retry: { maxAttempts: 1 },
  run: async ({ jobId, script, apiKey, settings }) => {
    const sql = database();
    const updateStage = stage => sql`
      UPDATE scene_generation_jobs
      SET status='running', stage=${stage}, updated_at=NOW()
      WHERE id=${jobId}
    `;

    try {
      await updateStage("planning");
      const plan = await generateJson({
        apiKey,
        prompt: buildScenePlanPrompt(script, settings),
        schema: planSchema
      });

      if (!Array.isArray(plan.scenes) || plan.scenes.length === 0) {
        throw new Error("Gemini did not produce any scenes.");
      }
      if (plan.scenes.length > 40) {
        throw new Error("Gemini produced more than 40 scenes. Reduce the script or request fewer scenes.");
      }

      const normalizedScenes = plan.scenes.map((scene, index) => ({
        ...scene,
        id: `scene-${String(index + 1).padStart(2, "0")}`,
        duration: Math.min(20, Math.max(3, Number(scene.duration) || settings.sceneSeconds))
      }));

      await updateStage("generating_code");
      const scenes = await mapWithLimit(normalizedScenes, 3, async (scene, index) => {
        const code = await generateCompleteSceneCode({
          apiKey,
          scene,
          prompt: buildSceneCodePrompt({
            scene,
            settings,
            creativeDirection: plan.creativeDirection || "",
            previousSceneTitles: normalizedScenes.slice(0, index).map(item => item.title)
          })
        });
        return { ...scene, code };
      });

      const result = {
        videoTitle: plan.videoTitle || "Untitled video",
        creativeDirection: plan.creativeDirection || "",
        settings,
        scenes
      };

      await sql`
        UPDATE scene_generation_jobs
        SET status='completed', stage='completed', result=${JSON.stringify(result)}::jsonb, updated_at=NOW()
        WHERE id=${jobId}
      `;
      return result;
    } catch (error) {
      const message = String(error.message || error);
      try {
        await sql`
          UPDATE scene_generation_jobs
          SET status='failed', stage='failed', error=${message}, updated_at=NOW()
          WHERE id=${jobId}
        `;
      } catch (persistError) {
        logger.error("Could not save scene-generation failure", { jobId, error: String(persistError) });
      }
      logger.error("Scene generation failed", { jobId, error: message });
      throw error;
    }
  }
});
