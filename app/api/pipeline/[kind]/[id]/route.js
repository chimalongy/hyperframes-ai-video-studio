import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request, { params }) {
  try {
    const { kind, id } = await params;
    if (!["scene", "video"].includes(kind)) {
      return NextResponse.json({ error: "Unknown pipeline job type." }, { status: 400 });
    }

    const sql = db();
    const rows = kind === "scene"
      ? await sql`SELECT id,script,status,stage,pipeline,workflow_id,result,pipeline_data,error,created_at,updated_at
          FROM scene_generation_jobs WHERE id=${id}`
      : await sql`SELECT id,script,status,stage,progress,pipeline,workflow_id,video_title AS title,
          modal_call_id,settings,scenes,result,error,created_at,updated_at
          FROM video_jobs WHERE id=${id}`;
    if (!rows.length) return NextResponse.json({ error: "Pipeline job not found." }, { status: 404 });

    const assets = kind === "video"
      ? await sql`SELECT scene_id,asset_type,url,storage_key,metadata,created_at
          FROM video_job_assets WHERE job_id=${id} ORDER BY created_at ASC`
      : [];
    return NextResponse.json(
      { job: { ...rows[0], kind }, assets },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    console.error("Could not load pipeline job details:", error);
    return NextResponse.json({ error: error.message || "Could not load pipeline job details." }, { status: 500 });
  }
}
