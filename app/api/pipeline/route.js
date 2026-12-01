import { NextResponse } from "next/server";
import { db } from "@/lib/db";
export const runtime = "nodejs";
export async function GET(request) {
  try {
    const sql=db();
    const postId = new URL(request.url).searchParams.get("postId");
    const [videos, scenes] = postId
      ? await Promise.all([
          sql`SELECT job.id,'video' AS kind,job.status,job.stage,job.progress,job.pipeline,job.workflow_id,
              job.video_title AS title,job.post_id,post.title AS post_title,job.error,job.created_at,job.updated_at
              FROM video_jobs AS job LEFT JOIN posts AS post ON post.id=job.post_id
              WHERE job.post_id=${postId} ORDER BY job.created_at DESC`,
          sql`SELECT job.id,'scene' AS kind,job.status,job.stage,NULL AS progress,job.pipeline,job.workflow_id,
              COALESCE(job.result->>'videoTitle',job.pipeline_data->'plan'->>'videoTitle','Scene generation') AS title,
              job.post_id,post.title AS post_title,job.error,job.created_at,job.updated_at
              FROM scene_generation_jobs AS job LEFT JOIN posts AS post ON post.id=job.post_id
              WHERE job.post_id=${postId} ORDER BY job.created_at DESC`
        ])
      : await Promise.all([
          sql`SELECT job.id,'video' AS kind,job.status,job.stage,job.progress,job.pipeline,job.workflow_id,
              job.video_title AS title,job.post_id,post.title AS post_title,job.error,job.created_at,job.updated_at
              FROM video_jobs AS job LEFT JOIN posts AS post ON post.id=job.post_id
              ORDER BY job.created_at DESC LIMIT 30`,
          sql`SELECT job.id,'scene' AS kind,job.status,job.stage,NULL AS progress,job.pipeline,job.workflow_id,
              COALESCE(job.result->>'videoTitle',job.pipeline_data->'plan'->>'videoTitle','Scene generation') AS title,
              job.post_id,post.title AS post_title,job.error,job.created_at,job.updated_at
              FROM scene_generation_jobs AS job LEFT JOIN posts AS post ON post.id=job.post_id
              ORDER BY job.created_at DESC LIMIT 30`
        ]);
    const orderedJobs=[...videos,...scenes].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
    const jobs=postId ? orderedJobs : orderedJobs.slice(0,40);
    return NextResponse.json({jobs},{headers:{"Cache-Control":"no-store"}});
  } catch(error) { return NextResponse.json({error:error.message || "Could not load pipeline."},{status:500}); }
}
