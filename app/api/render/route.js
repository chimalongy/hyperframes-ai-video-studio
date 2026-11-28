import { NextResponse } from "next/server";
import { renderScenes } from "@/lib/render";
import crypto from "node:crypto";

export const runtime = "nodejs";
export const maxDuration = 900;

export async function POST(request) {
  try {
    const body = await request.json();
    const { scenes, settings } = body;
    if (!Array.isArray(scenes) || scenes.length === 0) {
      return NextResponse.json({ error: "Generate scene code before rendering." }, { status: 400 });
    }
    if (scenes.length > 40) {
      return NextResponse.json({ error: "Maximum 40 scenes per render." }, { status: 400 });
    }

    const normalizedSettings = {
      width: Number(settings?.width) || 1080,
      height: Number(settings?.height) || 1920,
      fps: [24, 30, 60].includes(Number(settings?.fps)) ? Number(settings.fps) : 30
    };
    const jobId = /^[a-zA-Z0-9_-]{1,80}$/.test(body.jobId || "") ? body.jobId : `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;

    const result = await renderScenes({
      scenes,
      settings: normalizedSettings,
      jobId
    });

    return NextResponse.json({
      success: true,
      jobId,
      downloadUrl: `/api/download?job=${encodeURIComponent(jobId)}`,
      output: result.relativePath
    });
  } catch (error) {
    console.error("Render failed:", error);
    return NextResponse.json({ error: error.message || "Video rendering failed." }, { status: 500 });
  }
}