"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Activity, CheckCircle2, Circle, Film, GitBranch, LoaderCircle, Play, RefreshCw, RotateCcw, XCircle } from "lucide-react";

const SCENE_STEPS = [
  ["script_analysis","Script analysis","Groq plans the narrative and scene breakdown."],
  ["scene_code","Scene code generation","Groq writes HTML, CSS and JavaScript for each scene."]
];
const VIDEO_STEPS = [
  ["kokoro_audio","Narration generation","Kokoro generates the narration audio for each scene."],
  ["whisper_transcription","Audio transcription","Whisper generates transcripts and word timings."],
  ["modal_submission","Submit render to Modal","The scene package and audio are submitted to the renderer."],
  ["modal_render","Render and assemble","Modal renders scene MP4s, merges them and uploads the final video to R2."],
  ["finalize","Save final result","Neon is updated with the final video URL and completed status."]
];

function StateIcon({status}) {
  if (status==="completed") return <CheckCircle2 size={19} className="text-emerald-400"/>;
  if (status==="running") return <LoaderCircle size={19} className="animate-spin text-indigo-300"/>;
  if (status==="failed") return <XCircle size={19} className="text-red-400"/>;
  return <Circle size={19} className="text-slate-600"/>;
}
function time(value) {
  if (!value) return "Not started";
  try { return new Date(value).toLocaleString(); } catch { return value; }
}

export default function PipelinePage() {
  const [jobs,setJobs]=useState([]);
  const [selected,setSelected]=useState("");
  const [loading,setLoading]=useState(true);
  const [retrying,setRetrying]=useState("");
  const [notice,setNotice]=useState("");
  const [error,setError]=useState("");
  const active=jobs.find(job=>`${job.kind}:${job.id}`===selected) || jobs[0] || null;
  const steps=active?.kind==="scene" ? SCENE_STEPS : VIDEO_STEPS;

  const refresh=useCallback(async()=>{
    try {
      const res=await fetch("/api/pipeline",{cache:"no-store"});
      const data=await res.json();
      if(!res.ok) throw new Error(data.error || "Could not load pipeline.");
      setJobs(data.jobs || []);
      setSelected(current=>current || (data.jobs?.[0] ? `${data.jobs[0].kind}:${data.jobs[0].id}` : ""));
      setError("");
    } catch(e) { setError(e.message); }
    finally { setLoading(false); }
  },[]);

  useEffect(()=>{
    refresh();
    const timer=setInterval(refresh,5000);
    return ()=>clearInterval(timer);
  },[refresh]);

  async function retry(step) {
    if(!active) return;
    setRetrying(step); setNotice(""); setError("");
    try {
      const path=active.kind==="scene" ? `/api/generate/${active.id}/retry` : `/api/jobs/${active.id}/retry`;
      const res=await fetch(path,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({step})});
      const data=await res.json();
      if(!res.ok) throw new Error(data.error || "Could not retrigger step.");
      setNotice(`Started a new Cloudflare Workflow from "${step.replaceAll("_"," ")}".`);
      await refresh();
    } catch(e) { setError(e.message); }
    finally { setRetrying(""); }
  }

  const completed=steps.filter(([key])=>active?.pipeline?.[key]?.status==="completed").length;
  const percent=steps.length ? Math.round(completed/steps.length*100) : 0;

  return <main className="mx-auto min-h-screen max-w-[1500px] px-5 py-7 md:px-8 md:py-10">
    <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
      <div className="flex items-center gap-3">
        <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-300/20 bg-indigo-400/10 text-indigo-200"><Film size={22}/></div>
        <div><div className="text-lg font-bold">FrameForge <span className="text-indigo-300">AI</span></div><div className="text-xs text-slate-500">Production control center</div></div>
      </div>
      <nav className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-1 text-xs">
        <Link href="/" className="rounded-lg px-4 py-2 text-slate-400 hover:bg-white/[0.06]">Studio</Link>
        <Link href="/pipeline" className="rounded-lg bg-indigo-400/15 px-4 py-2 font-semibold text-indigo-200">Pipeline</Link>
        <Link href="/settings" className="rounded-lg px-4 py-2 text-slate-400 hover:bg-white/[0.06]">Settings</Link>
      </nav>
    </header>

    <section className="mb-7">
      <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-indigo-300"><GitBranch size={14}/> Workflow observability</div>
      <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Execution pipeline</h1>
      <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">Inspect every stage of scene generation and video production. Completed steps are retained; failed or completed steps can be rerun from that point without restarting earlier work.</p>
    </section>

    {notice && <div className="mb-4 rounded-xl border border-emerald-300/20 bg-emerald-400/[.07] p-3 text-sm text-emerald-200">{notice}</div>}
    {error && <div className="mb-4 rounded-xl border border-red-300/20 bg-red-400/[.07] p-3 text-sm text-red-200">{error}</div>}

    <div className="grid gap-5 lg:grid-cols-[350px_minmax(0,1fr)]">
      <aside className="panel rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-semibold">Recent executions</h2><button onClick={refresh} className="rounded-lg p-2 text-slate-400 hover:bg-white/[.06]" title="Refresh"><RefreshCw size={15}/></button></div>
        {loading ? <div className="flex items-center gap-2 p-5 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin"/> Loading executions...</div> :
        jobs.length===0 ? <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-500">No jobs yet. Generate a scene plan in Studio to start.</div> :
        <div className="space-y-2">{jobs.map(job=>{
          const key=`${job.kind}:${job.id}`;
          const activeItem=selected===key;
          return <button key={key} onClick={()=>setSelected(key)} className={`w-full rounded-xl border p-3 text-left transition ${activeItem?"border-indigo-300/30 bg-indigo-400/[.09]":"border-white/[.07] bg-black/10 hover:bg-white/[.035]"}`}>
            <div className="mb-1 flex items-center justify-between gap-2"><span className="text-[10px] uppercase tracking-wider text-slate-500">{job.kind==="scene"?"Scene generation":"Video render"}</span><span className={`text-[10px] uppercase ${job.status==="completed"?"text-emerald-300":job.status==="failed"?"text-red-300":"text-indigo-200"}`}>{job.status}</span></div>
            <div className="truncate text-xs font-medium text-slate-200">{job.title || job.id}</div>
            <div className="mt-1 truncate font-mono text-[10px] text-slate-600">{job.id}</div>
            <div className="mt-2 text-[10px] text-slate-500">{time(job.updated_at)}</div>
          </button>
        })}</div>}
      </aside>

      <section className="panel min-h-[540px] rounded-2xl p-5 md:p-7">
        {!active ? <div className="flex h-full min-h-[450px] flex-col items-center justify-center text-center"><Activity size={30} className="mb-3 text-slate-600"/><p className="text-sm text-slate-400">Select an execution to inspect its pipeline.</p></div> : <>
          <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
            <div><div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{active.kind==="scene"?"Scene generation workflow":"Video production workflow"}</div><h2 className="break-all text-lg font-semibold">{active.title || active.id}</h2><p className="mt-1 font-mono text-[10px] text-slate-500">{active.id}</p></div>
            <div className="rounded-xl border border-white/10 px-3 py-2 text-right"><div className="text-xl font-semibold tabular-nums">{percent}%</div><div className="text-[10px] text-slate-500">{completed} of {steps.length} stages complete</div></div>
          </div>
          <div className="mb-6 h-2 overflow-hidden rounded-full bg-white/[.06]"><div className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-cyan-300 transition-all" style={{width:`${percent}%`}}/></div>
          <div className="space-y-3">
            {steps.map(([key,title,description],index)=>{
              const item=active.pipeline?.[key] || {};
              const status=item.status || "pending";
              const canRetry=status==="failed" || status==="completed" || (status==="pending" && active.status==="failed");
              return <div key={key} className="rounded-xl border border-white/[.08] bg-black/15 p-4">
                <div className="flex flex-wrap items-start gap-3">
                  <div className="mt-0.5"><StateIcon status={status}/></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2"><span className="text-[10px] text-slate-600">{String(index+1).padStart(2,"0")}</span><h3 className="text-sm font-semibold">{title}</h3><span className={`rounded-full px-2 py-0.5 text-[9px] uppercase tracking-wider ${status==="completed"?"bg-emerald-400/10 text-emerald-300":status==="failed"?"bg-red-400/10 text-red-300":status==="running"?"bg-indigo-400/10 text-indigo-200":"bg-white/[.05] text-slate-500"}`}>{status}</span></div>
                    <p className="mt-1 text-xs leading-5 text-slate-400">{description}</p>
                    {key==="modal_render" && active.progress && <p className="mt-2 text-[10px] text-cyan-200">Scene rendering: {active.progress.completedScenes ?? 0}/{active.progress.totalScenes ?? "?"}{active.progress.percentage != null ? ` · ${active.progress.percentage}%` : ""}</p>}
                    {["scene_code","whisper_transcription"].includes(key) && <div className="mt-3 grid gap-1 sm:grid-cols-2">{Object.entries(active.pipeline || {}).filter(([childKey])=>childKey.startsWith(`${key}_scene-`)).sort(([a],[b])=>a.localeCompare(b)).map(([childKey,child])=><div key={childKey} className="flex items-center justify-between gap-2 rounded-lg bg-white/[.025] px-2.5 py-2 text-[10px]"><span className="truncate text-slate-400">{childKey.replace(`${key}_`,"")}</span><span className={child.status==="completed"?"text-emerald-300":child.status==="failed"?"text-red-300":child.status==="running"?"text-indigo-200":"text-slate-600"}>{child.status}</span></div>)}</div>}
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-slate-600"><span>Updated: {time(item.updatedAt)}</span>{item.error && <span className="text-red-300">Error: {item.error}</span>}</div>
                  </div>
                  <button disabled={!!retrying || status==="running"} onClick={()=>retry(key)} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[10px] font-medium text-slate-300 hover:border-indigo-300/30 hover:bg-indigo-400/[.07] disabled:cursor-not-allowed disabled:opacity-40" title={`Rerun from ${title}`}>
                    {retrying===key?<LoaderCircle size={13} className="animate-spin"/>:<RotateCcw size={13}/>} Retrigger
                  </button>
                </div>
              </div>
            })}
          </div>
          {active.error && <div className="mt-5 rounded-xl border border-red-300/20 bg-red-400/[.06] p-3 text-xs leading-5 text-red-200">{active.error}</div>}
          {active.result?.finalUrl && <a href={active.result.finalUrl} target="_blank" rel="noreferrer" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-emerald-400/10 px-4 py-3 text-xs font-semibold text-emerald-200 hover:bg-emerald-400/15"><Play size={14}/> Open final video</a>}
          <div className="mt-6 border-t border-white/[.07] pt-4 text-[10px] text-slate-600">Workflow ID: {active.workflow_id || "Pending assignment"} · Updated {time(active.updated_at)}</div>
        </>}
      </section>
    </div>
  </main>;
}
