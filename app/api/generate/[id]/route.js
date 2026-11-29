import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(_request, { params }) {
  try {
    const { id } = await params;
    const rows = await db()`SELECT id,status,stage,pipeline,workflow_id,result,error,created_at,updated_at FROM scene_generation_jobs WHERE id=${id}`;
    if (!rows.length) {
      return NextResponse.json({ error: "Generation job not found." }, { status: 404 });
    }
    return NextResponse.json(rows[0], { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not read scene-generation status:", error);
    return NextResponse.json({ error: error.message || "Could not read generation status." }, { status: 500 });
  }
}
