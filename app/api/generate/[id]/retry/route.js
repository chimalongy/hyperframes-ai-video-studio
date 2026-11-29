import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { startCloudflareWorkflow } from "@/lib/cloudflare-workflows";
import { getGroqSettings } from "@/lib/groq-settings";
export const runtime = "nodejs";
export async function POST(request,{params}) {
  try {
    const {id}=await params;
    const body=await request.json();
    if (!["script_analysis","scene_code"].includes(body.step)) return NextResponse.json({error:"Unknown pipeline step."},{status:400});
    if (body.sceneId && body.step !== "scene_code") return NextResponse.json({error:"A scene can only be retried during scene code generation."},{status:400});
    const rows=await db()`SELECT id,pipeline,result,pipeline_data FROM scene_generation_jobs WHERE id=${id}`;
    if(!rows.length) return NextResponse.json({error:"Scene generation job not found."},{status:404});
    if(!(await getGroqSettings()).apiKey) return NextResponse.json({error:"GROQ_API_KEY is not configured. Save it in the Settings page."},{status:400});
    if (body.sceneId) {
      const job = rows[0];
      const scenes = job.result?.scenes || job.pipeline_data?.plan?.scenes || job.pipeline_data?.scenes || [];
      if (!scenes.some(scene => scene.id === body.sceneId)) return NextResponse.json({error:"Scene not found in this generation job."},{status:404});
      if (job.pipeline?.[`scene_code_${body.sceneId}`]?.status === "running") {
        return NextResponse.json({error:"This scene is already being generated."},{status:409});
      }
    }
    await db()`UPDATE scene_generation_jobs SET status='queued',error=NULL,updated_at=NOW() WHERE id=${id}`;
    const started=await startCloudflareWorkflow("/retry",{kind:"scene",jobId:id,startAt:body.step,sceneId:body.sceneId});
    return NextResponse.json({workflowId:started.workflowId,jobId:id,status:"queued"});
  } catch(error) { return NextResponse.json({error:error.message || "Could not retry scene step."},{status:500}); }
}
