import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const maxDuration = 60;

async function responseData(response) {
  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch {
    return { error: raw };
  }
}

function errorMessage(data, fallback) {
  return data?.detail || data?.error || data?.message || fallback;
}

export async function POST(_request, { params }) {
  try {
    const { id } = await params;
    const databaseUrl = process.env.DATABASE_URL;
    const modalBase = process.env.MODAL_RENDER_API_URL?.replace(/\/+$/, "");
    const workerBase = process.env.CLOUDFLARE_WORKFLOWS_URL?.replace(/\/+$/, "");
    if (!databaseUrl || !modalBase || !workerBase) {
      return NextResponse.json({ error: "Database, Modal renderer, and Cloudflare Worker URLs must be configured." }, { status: 500 });
    }

    const modalResponse = await fetch(`${modalBase}/cancel`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobId: id, database_url: databaseUrl }),
      cache: "no-store"
    });
    const modalResult = await responseData(modalResponse);
    if (!modalResponse.ok) {
      return NextResponse.json(
        { error: errorMessage(modalResult, "Modal could not cancel the render.") },
        { status: modalResponse.status }
      );
    }
    if (modalResult.status === "completed") {
      return NextResponse.json({ jobId: id, status: "completed", result: modalResult.result || null });
    }
    if (!["cancelled", "cancel_requested"].includes(modalResult.status)) {
      return NextResponse.json({ error: "Modal did not confirm render cancellation." }, { status: 502 });
    }

    const workerResponse = await fetch(`${workerBase}/cancel-video`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jobId: id, config: { DATABASE_URL: databaseUrl } }),
      cache: "no-store"
    });
    const workerResult = await responseData(workerResponse);
    if (!workerResponse.ok && workerResult.status !== "completed") {
      return NextResponse.json(
        { error: `Modal render was cancelled, but the workflow could not be stopped: ${errorMessage(workerResult, "Cloudflare cancellation failed.")}` },
        { status: 502 }
      );
    }

    return NextResponse.json({ jobId: id, status: workerResult.status || modalResult.status });
  } catch (error) {
    console.error("Could not cancel Modal render:", error);
    return NextResponse.json({ error: error.message || "Could not cancel Modal render." }, { status: 500 });
  }
}
