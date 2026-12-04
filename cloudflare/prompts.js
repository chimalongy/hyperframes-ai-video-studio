export const sceneCodeSchema = {
  type: "object",
  properties: {
    html: { type: "string" },
    css: { type: "string" },
    javascript: { type: "string" },
    designNotes: { type: "string" },
  },
  required: ["html", "css", "javascript", "designNotes"],
};

export function buildSceneCodeBatchSchema(scenes) {
  return {
    type: "object",
    properties: Object.fromEntries(
      scenes.map((scene) => [scene.id, sceneCodeSchema]),
    ),
    required: scenes.map((scene) => scene.id),
  };
}

export const DEFAULT_LLM_MODEL = "moonshotai/Kimi-K3.1-Pro";

export function buildLlmJsonRequest(prompt, schema, model) {
  return {
    model: model || DEFAULT_LLM_MODEL,
    messages: [
      {
        role: "system",
        content:
          "You are a motion-graphics director and creative developer. Return only valid JSON matching the requested schema, with no markdown fences or extra commentary.",
      },
      {
        role: "user",
        content: `${prompt}\n\nJSON schema:\n${JSON.stringify(schema)}`,
      },
    ],
    temperature: 0.3,
    top_p: 0.9,
    stream: false,
    reasoning_effort: "none",
    response_format: { type: "json_object" },
  };
}

export function resolveSceneAudioDuration(audioMetadata, transcript) {
  const audioDuration = Number(audioMetadata?.duration);
  if (Number.isFinite(audioDuration) && audioDuration > 0) return audioDuration;

  const transcriptDuration = Number(transcript?.duration);
  if (Number.isFinite(transcriptDuration) && transcriptDuration > 0)
    return transcriptDuration;

  let latestEnd = 0;
  for (const item of [
    ...(Array.isArray(transcript?.words) ? transcript.words : []),
    ...(Array.isArray(transcript?.segments) ? transcript.segments : []),
  ]) {
    const end = Number(item?.end);
    if (Number.isFinite(end) && end > latestEnd) latestEnd = end;
  }
  return latestEnd || null;
}

export const scenePlanSchema = {
  type: "object",
  properties: {
    videoTitle: { type: "string" },
    creativeDirection: { type: "string" },
    scenes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          title: { type: "string" },
          narration: { type: "string" },
          visualDescription: { type: "string" },
          animationPlan: { type: "string" },
          duration: { type: "number" },
          transitionOut: { type: "string" },
        },
        required: [
          "id",
          "title",
          "narration",
          "visualDescription",
          "animationPlan",
          "duration",
          "transitionOut",
        ],
      },
    },
  },
  required: ["videoTitle", "creativeDirection", "scenes"],
};

export function buildScenePlanPrompt(script, settings) {
  return `
You are a senior motion-graphics director and visual storyteller.
Break the supplied narration into a sequence of visually distinct scenes for a code-generated educational explainer video.

VIDEO SETTINGS
- Canvas: ${settings.width}x${settings.height}
- Frame rate: ${settings.fps} fps
- Visual direction: ${settings.style}
- Target scene duration: approximately ${settings.sceneSeconds} seconds; vary when the narration requires it.
- Narration will be generated separately for each scene using the same Kokoro voice and speed. Design visual timing to support the exact narration excerpt.

IMPORTANT
- Preserve the script's meaning and order. Do not invent claims.
- Split at natural visual/story beats, not mechanically by word count.
- Each scene must communicate one clear visual idea.
- Be specific about what the viewer sees and how it changes over time.
- Avoid repeating the same composition in adjacent scenes.
- Use a mix of typography, diagrams, data visualizations, abstract forms, interface-like elements and visual metaphors as appropriate.
- Do not require stock footage, external images, or image generation. Create visuals with HTML, CSS, SVG and JavaScript.
- Keep on-screen text concise. Do not put the entire narration on screen.
- Estimate each scene duration based on the amount of visual information. Use 3–12 seconds normally.
- Return only valid JSON matching the requested structure.

SCRIPT:
${script}

Return:
{
  "videoTitle": "short title",
  "creativeDirection": "overall visual concept",
  "scenes": [
    {
      "id": "scene-01",
      "title": "short scene title",
      "narration": "the exact script excerpt covered by this scene",
      "visualDescription": "specific visual concept and composition",
      "animationPlan": "ordered description of the motion across the scene",
      "duration": 7,
      "transitionOut": "how this scene should visually conclude"
    }
  ]
}
`;
}

export function buildSceneCodePrompt({
  scene,
  settings,
  creativeDirection,
  previousSceneTitles,
  timing,
}) {
  const audioDuration =
    Number(timing?.audioDuration) || Number(scene.duration) || 0;
  const sceneDuration = Number(scene.duration) || audioDuration;
  const timedScene = {
    id: scene.id,
    title: scene.title,
    narration: scene.narration,
    visualDescription: scene.visualDescription,
    animationPlan: scene.animationPlan,
    plannedDuration: Number(scene.plannedDuration ?? scene.duration) || null,
    duration: sceneDuration,
    transitionOut: scene.transitionOut,
  };
  const transcript = timing
    ? {
        text: timing.transcript?.text || "",
        segments: Array.isArray(timing.transcript?.segments)
          ? timing.transcript.segments
              .filter(
                (segment) =>
                  segment &&
                  typeof segment === "object" &&
                  Number.isFinite(Number(segment.start)) &&
                  Number.isFinite(Number(segment.end)),
              )
              .map((segment) => ({
                start: Number(segment.start),
                end: Number(segment.end),
                text: String(segment.text || "").trim(),
              }))
          : [],
        words: Array.isArray(timing.transcript?.words)
          ? timing.transcript.words
              .filter(
                (word) =>
                  word &&
                  typeof word === "object" &&
                  Number.isFinite(Number(word.start)) &&
                  Number.isFinite(Number(word.end)),
              )
              .map((word) => ({
                start: Number(word.start),
                end: Number(word.end),
                word: String(word.word || word.text || "").trim(),
              }))
          : [],
      }
    : null;
  return `
You are an expert creative developer writing a complete, original motion-graphics scene for HyperFrames.
Generate the visual implementation for ONE scene. The code must be written specifically for this scene's concept; do not use a generic reusable template.

GLOBAL ART DIRECTION:
${creativeDirection}

SCENE:
${JSON.stringify(timedScene, null, 2)}

${
  transcript
    ? `ACTUAL NARRATION TIMING:
- Audio duration: ${audioDuration} seconds.
- Full scene duration: ${sceneDuration} seconds.
- The script excerpt above is the source of truth for spoken wording. Whisper text below is only a timing reference; do not copy recognition errors.
- Use phrase and word timings to pace relevant visual reveals and optional short captions. Do not force a caption for every word. If the scene outlasts the audio, complete the visual ending during the remaining time.
- Timed transcript:
${JSON.stringify(transcript, null, 2)}`
    : ""
}

PREVIOUS SCENES (avoid repeating their visual composition):
${previousSceneTitles.join(" | ") || "None"}

OUTPUT SETTINGS:
- Canvas: ${settings.width}x${settings.height}
- FPS: ${settings.fps}
- Duration: exactly ${sceneDuration} seconds; narration lasts ${audioDuration} seconds
- Style: ${settings.style}

REQUIRED OUTPUT JSON:
{
  "html": "body markup only, no html/head/body tags",
  "css": "CSS for this scene",
  "javascript": "JavaScript that creates and registers the GSAP timeline",
  "designNotes": "brief explanation of the visual choices"
}

TECHNICAL CONTRACT — FOLLOW EXACTLY:
1. Create an original composition using HTML, CSS, inline SVG and JavaScript. You may create SVG paths, shapes, gradients, filters, grids, nodes, charts, diagrams and custom visual metaphors.
2. Do not use external images, remote assets, video, audio, iframes, fetch, network requests, or external libraries other than the GSAP script already supplied by the host.
3. Do not include <html>, <head>, <body>, <script>, or <style> tags in the html field. Put CSS in css and JavaScript in javascript.
4. Use unique IDs/classes prefixed with "${scene.id}-" to avoid collisions.
5. The JavaScript must create a finite paused GSAP timeline and register it:
   window.__timelines = window.__timelines || {};
   const tl = gsap.timeline({ paused: true });
   ... animations ...
   window.__timelines["${scene.id}"] = tl;
6. Use gsap.fromTo() rather than gsap.from() so seeking and re-rendering are deterministic.
7. Animate all key visual elements deliberately. Use meaningful sequencing, easing, stagger, drawing/revealing SVG paths, counters or diagram connections where suitable.
8. The timeline must not exceed ${sceneDuration} seconds. Finish by that time.
9. Set initial visual states in CSS or fromTo start values. Do not rely on infinite animation, setInterval, requestAnimationFrame, or time-based loops.
10. Make the scene visually complete at frame 0 and at its final frame. Use a full-canvas composition with thoughtful negative space.
11. Avoid tiny text. Prioritize visual communication over dense labels.
12. Use responsive-independent pixel positioning for the exact canvas size.
13. Do not include markdown fences. Return valid JSON only.
14. Return one compact JSON object with no markdown fences. Inside string values, encode line breaks as \\n, embedded quotes as \\" and backslashes as \\\\. Never put raw line breaks or unescaped control characters inside a JSON string.

The scene should look like a polished, premium technology documentary motion graphic, not a web dashboard.
`;
}

export function buildSceneCodeRepairPrompt({
  scene,
  settings,
  creativeDirection,
  previousSceneTitles,
  timing,
  existingCode,
  error,
}) {
  const basePrompt = buildSceneCodePrompt({
    scene,
    settings,
    creativeDirection,
    previousSceneTitles,
    timing,
  });
  return `${basePrompt}

PREVIOUSLY GENERATED CODE THAT FAILED:
${JSON.stringify(existingCode, null, 2)}

ERROR TO FIX:
${String(error || "Unknown scene code or render error").slice(0, 3000)}

REPAIR INSTRUCTIONS:
- Fix the error above in the previously generated code while keeping the scene plan, visual concept, and narration timing.
- Ensure every variable and identifier in "javascript" is declared before use, there are no typos or missing line breaks (such as "ntl" instead of "tl"), no closing </script> or </style> tags appear, and window.__timelines["${scene.id}"] = tl; is registered.
- Return only the corrected valid JSON object with non-empty html, css, javascript, and designNotes fields.`;
}

export function buildAllSceneCodePrompt({
  scenes,
  settings,
  creativeDirection,
}) {
  const scenePrompts = scenes
    .map((item, index) => {
      const { timing, ...scene } = item;
      return `
SCENE ${scene.id} (${index + 1} of ${scenes.length})
${buildSceneCodePrompt({
  scene,
  settings,
  creativeDirection,
  previousSceneTitles: scenes.slice(0, index).map((previous) => previous.title),
  timing,
})}
`;
    })
    .join("\n");

  return `
You are an expert creative developer writing original motion-graphics scenes for HyperFrames.
Generate complete implementations for ALL ${scenes.length} scenes below in a single response.

OUTPUT FORMAT:
- Return exactly one valid JSON object, with no markdown fences or text outside the JSON.
- Include exactly one top-level property for each scene ID: ${scenes.map((scene) => scene.id).join(", ")}.
- The value for each scene ID must be an object with non-empty string fields: html, css, javascript, and designNotes.
- Do not omit, rename, or add scene IDs.
- Escape line breaks as \\n, embedded quotes as \\" and backslashes as \\\\ inside JSON strings. Never include raw line breaks or unescaped control characters inside a JSON string.

GLOBAL ART DIRECTION:
${creativeDirection || "Follow the visual direction and style specified for each scene."}

${scenePrompts}
`;
}
