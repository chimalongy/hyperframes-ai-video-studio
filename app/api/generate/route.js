import { NextResponse } from "next/server";
import { generateJson } from "@/lib/gemini";
import { buildScenePlanPrompt, buildSceneCodePrompt } from "@/lib/prompts";

export const runtime = "nodejs";
export const maxDuration = 300;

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

export async function POST(request) {
  try {
    const body = await request.json();
    const { script, apiKey, settings } = body;

    if (!script || script.trim().length < 80) {
      return NextResponse.json({ error: "Paste a script with at least 80 characters." }, { status: 400 });
    }
    if (!apiKey?.trim()) {
      return NextResponse.json({ error: "Gemini API key is required." }, { status: 400 });
    }

    const safeSettings = {
      width: Number(settings?.width) === 1920 ? 1920 : 1080,
      height: Number(settings?.height) === 1080 ? 1080 : 1920,
      fps: [24, 30, 60].includes(Number(settings?.fps)) ? Number(settings.fps) : 30,
      sceneSeconds: Math.min(12, Math.max(3, Number(settings?.sceneSeconds) || 7)),
      style: String(settings?.style || "Dark premium technology documentary; black/charcoal backgrounds, white typography, restrained cyan and amber accents.")
    };

    // Stage 1: Ask Gemini to plan the scenes.
    const plan = await generateJson({
      apiKey,
      prompt: buildScenePlanPrompt(script, safeSettings),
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
      duration: Math.min(20, Math.max(3, Number(scene.duration) || safeSettings.sceneSeconds))
    }));

    // Stage 2: Generate independent code for every planned scene.
    // Limit concurrency to reduce API bursts and rate-limit errors.
    const codedScenes = await mapWithLimit(normalizedScenes, 3, async (scene, index) => {
      const code = await generateJson({
        apiKey,
        prompt: buildSceneCodePrompt({
          scene,
          settings: safeSettings,
          creativeDirection: plan.creativeDirection || "",
          previousSceneTitles: normalizedScenes.slice(0, index).map(item => item.title)
        }),
        schema: codeSchema
      });

      if (!code.html || !code.css || !code.javascript) {
        throw new Error(`Gemini returned incomplete code for ${scene.title}.`);
      }
      return { ...scene, code };
    });

    return NextResponse.json({
      videoTitle: plan.videoTitle || "Untitled video",
      creativeDirection: plan.creativeDirection || "",
      settings: safeSettings,
      scenes: codedScenes
    });
  } catch (error) {
    console.error("Scene generation failed:", error);
    return NextResponse.json({ error: error.message || "Scene generation failed." }, { status: 500 });
  }
}