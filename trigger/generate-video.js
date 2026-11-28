import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { task, logger } from "@trigger.dev/sdk";
import { neon } from "@neondatabase/serverless";

const sql = () => {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing in Trigger.dev environment.");
  return neon(process.env.DATABASE_URL);
};
const required = (name) => { if (!process.env[name]) throw new Error(`${name} is not configured.`); return process.env[name]; };
async function requestJson(url, options={}) {
  const response = await fetch(url,{...options,headers:{"content-type":"application/json",...(options.headers||{})}});
  const text = await response.text();
  let data; try { data=JSON.parse(text); } catch { data={error:text.slice(0,1000)}; }
  if(!response.ok) throw new Error(`${url} returned ${response.status}: ${data.error || text.slice(0,500)}`);
  return data;
}
export const generateVideo = task({
  id: "generate-video",
  maxDuration: 3600,
  retry: { maxAttempts: 3, factor: 2, minTimeoutInMs: 5000, maxTimeoutInMs: 60000 },
  run: async ({jobId}) => {
    const database=sql();
    const rows=await database`SELECT * FROM video_jobs WHERE id=${jobId}`;
    if(!rows.length) throw new Error(`Job ${jobId} not found`);
    const job=rows[0], scenes=job.scenes;
    const update=async(stage,status="running",progress={})=>database`UPDATE video_jobs SET stage=${stage},status=${status},progress=${JSON.stringify(progress)}::jsonb,updated_at=NOW() WHERE id=${jobId}`;
    try {
      await update("generating_audio");
      const credentials={
        account_id:required("R2_ACCOUNT_ID"),
        access_key_id:required("R2_ACCESS_KEY_ID"),
        secret_access_key:required("R2_SECRET_ACCESS_KEY"),
        bucket:process.env.R2_BUCKET || "faceless-media",
        public_url:required("R2_PUBLIC_URL")
      };
      const kokoro=required("KOKORO_API_URL").replace(/\/$/,"");
      const audio=await requestJson(`${kokoro}/bulk-generate`,{method:"POST",body:JSON.stringify({
        voice:process.env.KOKORO_VOICE || "af_heart",
        speed:Number(process.env.KOKORO_SPEED || 1),
        channel_slug:"frameforge",topic_slug:jobId,
        scenes:scenes.map((s,i)=>({scene_index:i+1,text:s.narration,audio_text:s.narration})),
        r2_credentials:credentials
      })});
      if(!audio.success || !Array.isArray(audio.audios)) throw new Error("Kokoro did not return successful scene audio.");
      const audioByIndex=new Map(audio.audios.map(a=>[Number(a.scene_index),a]));
      await update("transcribing");
      const whisper=required("WHISPER_API_URL").replace(/\/$/,"");
      const enriched=[];
      for(let i=0;i<scenes.length;i++){
        const a=audioByIndex.get(i+1);
        if(!a?.success || !a.public_url) throw new Error(`Audio missing for scene ${i+1}`);
        const transcript=await requestJson(`${whisper}/transcribe`,{method:"POST",body:JSON.stringify({url:a.public_url,language:process.env.WHISPER_LANGUAGE || "en"})});
        enriched.push({...scenes[i],audio:{url:a.public_url,r2Key:a.r2_key,duration:a.duration},transcript:{text:transcript.text,words:transcript.words || [],segments:transcript.segments || []}});
        await database`INSERT INTO video_job_assets(job_id,scene_id,asset_type,url,storage_key,metadata) VALUES (${jobId},${scenes[i].id},'audio',${a.public_url},${a.r2_key || null},${JSON.stringify({duration:a.duration,size_bytes:a.size_bytes})}::jsonb)`;
        await database`INSERT INTO video_job_assets(job_id,scene_id,asset_type,metadata) VALUES (${jobId},${scenes[i].id},'transcript',${JSON.stringify({text:transcript.text,words:transcript.words || [],segments:transcript.segments || []})}::jsonb)`;
        await update("transcribing","running",{completed:i+1,total:scenes.length});
      }
      await update("rendering");
      const app=required("APP_BASE_URL").replace(/\/$/,"");
      const rendered=await requestJson(`${app}/api/render`,{method:"POST",body:JSON.stringify({scenes:enriched,settings:job.settings,jobId})});
      const videoResponse=await fetch(`${app}${rendered.downloadUrl}`);
      if(!videoResponse.ok) throw new Error(`Could not retrieve rendered video: HTTP ${videoResponse.status}`);
      const videoBytes=Buffer.from(await videoResponse.arrayBuffer());
      const accountId=required("R2_ACCOUNT_ID"), bucket=process.env.R2_BUCKET || "faceless-media";
      const finalKey=`frameforge/jobs/${jobId}/output/final-video.mp4`;
      const s3=new S3Client({region:"auto",endpoint:`https://${accountId}.r2.cloudflarestorage.com`,credentials:{accessKeyId:required("R2_ACCESS_KEY_ID"),secretAccessKey:required("R2_SECRET_ACCESS_KEY")}});
      await s3.send(new PutObjectCommand({Bucket:bucket,Key:finalKey,Body:videoBytes,ContentType:"video/mp4"}));
      const finalUrl=`${required("R2_PUBLIC_URL").replace(/\/$/,"")}/${finalKey}`;
      const finalResult={...rendered,finalUrl,storageKey:finalKey};
      await database`INSERT INTO video_job_assets(job_id,asset_type,url,storage_key,metadata) VALUES (${jobId},'final_video',${finalUrl},${finalKey},${JSON.stringify({bytes:videoBytes.length})}::jsonb)`;
      await database`UPDATE video_jobs SET status='completed',stage='completed',result=${JSON.stringify(finalResult)}::jsonb,updated_at=NOW() WHERE id=${jobId}`;
      return {jobId,...finalResult};
    } catch(error) {
      await database`UPDATE video_jobs SET status='failed',stage='failed',error=${String(error.message || error)},updated_at=NOW() WHERE id=${jobId}`;
      logger.error("Video generation failed",{jobId,error:String(error)});
      throw error;
    }
  }
});
