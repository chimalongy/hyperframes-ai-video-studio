export function normalizeScenePlan(input, settings = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Scene plan must be a JSON object.");
  }
  if (!Array.isArray(input.scenes) || input.scenes.length < 1 || input.scenes.length > 40) {
    throw new Error("Scene plan must contain between 1 and 40 scenes.");
  }
  if (typeof input.videoTitle !== "string" || !input.videoTitle.trim()
    || typeof input.creativeDirection !== "string") {
    throw new Error("Scene plan must include videoTitle and creativeDirection strings.");
  }

  const requiredText = ["title", "narration", "visualDescription", "animationPlan", "transitionOut"];
  const scenes = input.scenes.map((scene, index) => {
    if (!scene || typeof scene !== "object" || Array.isArray(scene)
      || requiredText.some(field => typeof scene[field] !== "string" || !scene[field].trim())
      || typeof scene.duration !== "number" || !Number.isFinite(scene.duration)) {
      throw new Error(`Scene ${index + 1} must include title, narration, visualDescription, animationPlan, duration, and transitionOut.`);
    }
    return {
      id: `scene-${String(index + 1).padStart(2, "0")}`,
      title: scene.title.trim(),
      narration: scene.narration.trim(),
      visualDescription: scene.visualDescription.trim(),
      animationPlan: scene.animationPlan.trim(),
      duration: Math.min(20, Math.max(3, scene.duration || settings.sceneSeconds || 7)),
      transitionOut: scene.transitionOut.trim()
    };
  });

  return {
    videoTitle: input.videoTitle.trim(),
    creativeDirection: input.creativeDirection.trim(),
    scenes
  };
}
