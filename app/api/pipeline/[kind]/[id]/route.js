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
      ? await sql`SELECT job.id,job.script,job.status,job.stage,job.pipeline,job.workflow_id,job.result,
          job.pipeline_data,job.post_id,post.title AS post_title,job.error,job.created_at,job.updated_at
          FROM scene_generation_jobs AS job LEFT JOIN posts AS post ON post.id=job.post_id
          WHERE job.id=${id}`
      : await sql`SELECT job.id,job.script,job.status,job.stage,job.progress,job.pipeline,job.workflow_id,
          job.video_title AS title,job.modal_call_id,job.settings,job.scenes,job.result,job.post_id,
          post.title AS post_title,job.error,job.created_at,job.updated_at
          FROM video_jobs AS job LEFT JOIN posts AS post ON post.id=job.post_id
          WHERE job.id=${id}`;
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
