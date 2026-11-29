import { NextResponse } from "next/server";
import { db } from "@/lib/db";
export const runtime = "nodejs";
export async function GET(_request,{params}) {
  try {
    const {id}=await params;
    const rows=await db()`SELECT id,status,stage,progress,pipeline,workflow_id,video_title,result,error,created_at,updated_at FROM video_jobs WHERE id=${id}`;
    if(!rows.length) return NextResponse.json({error:"Job not found."},{status:404});
    return NextResponse.json(rows[0]);
  } catch(e) { return NextResponse.json({error:e.message},{status:500}); }
}
