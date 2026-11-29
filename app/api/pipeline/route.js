import { NextResponse } from "next/server";
import { db } from "@/lib/db";
export const runtime = "nodejs";
export async function GET() {
  try {
    const sql=db();
    const [videos, scenes] = await Promise.all([
      sql`SELECT id,'video' AS kind,status,stage,progress,pipeline,workflow_id,video_title AS title,error,created_at,updated_at FROM video_jobs ORDER BY created_at DESC LIMIT 30`,
      sql`SELECT id,'scene' AS kind,status,stage,NULL AS progress,pipeline,workflow_id,
          COALESCE(result->>'videoTitle',pipeline_data->'plan'->>'videoTitle','Scene generation') AS title,
          error,created_at,updated_at FROM scene_generation_jobs ORDER BY created_at DESC LIMIT 30`
    ]);
    const jobs=[...videos,...scenes].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at)).slice(0,40);
    return NextResponse.json({jobs},{headers:{"Cache-Control":"no-store"}});
  } catch(error) { return NextResponse.json({error:error.message || "Could not load pipeline."},{status:500}); }
}
