import { NextResponse } from "next/server";
import fs from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const job = searchParams.get("job") || "";
  if (!/^\d{13}-[a-f0-9]{8}$/.test(job)) {
    return NextResponse.json({ error: "Invalid render ID." }, { status: 400 });
  }

  const root = path.resolve(process.env.VIDEO_WORK_DIR || "./data");
  const file = path.join(root, "jobs", job, "output", "final-video.mp4");

  try {
    const data = await fs.readFile(file);
    return new NextResponse(data, {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Disposition": 'attachment; filename="generated-video.mp4"',
        "Content-Length": String(data.length),
        "Cache-Control": "no-store"
      }
    });
  } catch {
    return NextResponse.json({ error: "Rendered video not found." }, { status: 404 });
  }
}