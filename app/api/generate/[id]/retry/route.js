import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
import { assertLlmReady } from "@/lib/llm-settings";
export const runtime = "nodejs";
export async function POST(request,{params}) {
  try {
    const {id}=await params;
    const body=await request.json();
    if (body.step !== "script_analysis") return NextResponse.json({error:"Only scene planning can be retried from this job."},{status:400});
    const rows=await db()`SELECT id,pipeline,result,pipeline_data FROM scene_generation_jobs WHERE id=${id}`;
    if(!rows.length) return NextResponse.json({error:"Scene generation job not found."},{status:404});
    try {
      await assertLlmReady();
    } catch (error) {
      return NextResponse.json({ error: error.message }, { status: error.status || 400 });
    }
    await db()`UPDATE scene_generation_jobs SET status='queued',error=NULL,updated_at=NOW() WHERE id=${id}`;
    const started=await startCloudflareWorkflow("/retry",{kind:"scene",jobId:id,startAt:body.step});
    return NextResponse.json({workflowId:started.workflowId,jobId:id,status:"queued"});
  } catch(error) { return NextResponse.json({error:error.message || "Could not retry scene step."},{status:500}); }
}
