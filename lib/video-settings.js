export const DEFAULT_VIDEO_SETTINGS = {
  width: 1080,
  height: 1920,
  fps: 30,
  sceneSeconds: 7,
  style: "Dark premium technology documentary. Near-black backgrounds, crisp white typography, restrained cyan and amber accents, elegant technical diagrams, dimensional depth, precise motion."
};

export function normalizeVideoSettings(input = {}) {
  if (!input || typeof input !== "object" || Array.isArray(input)) input = {};
  return {
    width: Number(input.width) === 1920 ? 1920 : 1080,
    height: Number(input.height) === 1080 ? 1080 : 1920,
    fps: [24, 30, 60].includes(Number(input.fps)) ? Number(input.fps) : 30,
    sceneSeconds: Math.min(12, Math.max(3, Number(input.sceneSeconds) || 7)),
    style: String(input.style || DEFAULT_VIDEO_SETTINGS.style)
  };
}
