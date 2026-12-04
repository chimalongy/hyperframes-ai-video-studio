"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity, AudioLines, CheckCircle2, Circle, ClipboardPaste, Code2, Copy, FileText,
  Film, GitBranch, LoaderCircle, Play, RefreshCw, RotateCcw, X, XCircle
} from "lucide-react";

function time(value) {
  if (!value) return "Not started";
  try { return new Date(value).toLocaleString(); } catch { return String(value); }
}

function pretty(value) {
  return JSON.stringify(value ?? {}, null, 2);
}

function StatusIcon({ status, size = 18 }) {
  if (status === "completed") return <CheckCircle2 size={size} className="shrink-0 text-emerald-400" />;
  if (status === "running" || status === "cancel_requested") return <LoaderCircle size={size} className="shrink-0 animate-spin text-indigo-300" />;
  if (status === "failed") return <XCircle size={size} className="shrink-0 text-red-400" />;
  if (status === "cancelled") return <XCircle size={size} className="shrink-0 text-slate-400" />;
  return <Circle size={size} className="shrink-0 text-slate-600" />;
}

function StatusPill({ status }) {
  const styles = status === "completed"
    ? "bg-emerald-400/10 text-emerald-300"
    : status === "failed"
      ? "bg-red-400/10 text-red-300"
      : status === "running"
        ? "bg-indigo-400/10 text-indigo-200"
        : status === "cancel_requested"
          ? "bg-indigo-400/10 text-indigo-200"
        : status === "cancelled"
          ? "bg-slate-400/10 text-slate-300"
        : "bg-white/[.05] text-slate-500";
  const label = status === "cancel_requested" ? "cancelling" : status || "pending";
  return <span className={`rounded-full px-2.5 py-1 text-[10px] uppercase tracking-wider ${styles}`}>{label}</span>;
}

function Connector() {
  return <div aria-hidden="true" className="ml-[19px] h-6 border-l border-dashed border-indigo-300/20" />;
}

function FlowNode({ index, title, description, status, onOpen, onRetry, retrying, retryLabel, onCancel, cancelling, error, children }) {
  return (
    <div className="flex items-start gap-3 md:gap-4">
      <div className="mt-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/10 bg-[#0b1020]">
        <StatusIcon status={status} />
      </div>
      <section className="min-w-0 flex-1 rounded-2xl border border-white/[.08] bg-black/15 p-4 md:p-5">
        <div className="flex flex-wrap items-start gap-3">
          <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span className="text-[10px] text-slate-600">{String(index).padStart(2, "0")}</span>
              <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
              <StatusPill status={status} />
            </div>
            <p className="text-xs leading-5 text-slate-400">{description}</p>
          </button>
          {onRetry && (
            <button type="button" disabled={!!retrying || status === "running"} onClick={onRetry} className="flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-2 text-[10px] font-medium text-slate-300 hover:border-indigo-300/30 hover:bg-indigo-400/[.07] disabled:cursor-not-allowed disabled:opacity-40">
              {retrying ? <LoaderCircle size={13} className="animate-spin" /> : <RotateCcw size={13} />}
              {retrying ? "Starting..." : retryLabel || "Retry stage"}
            </button>
          )}
          {onCancel && (
            <button type="button" disabled={!!cancelling} onClick={onCancel} className="flex items-center gap-1.5 rounded-lg border border-red-300/20 px-3 py-2 text-[10px] font-medium text-red-200 hover:border-red-300/40 hover:bg-red-400/[.07] disabled:cursor-not-allowed disabled:opacity-40">
              {cancelling ? <LoaderCircle size={13} className="animate-spin" /> : <X size={13} />}
              {cancelling ? "Cancelling..." : "Cancel render"}
            </button>
          )}
        </div>
        {error && <div className="mt-3 rounded-lg border border-red-300/15 bg-red-400/[.05] p-2 text-xs leading-5 text-red-200"><ErrorDetails error={error} /></div>}
        {children}
      </section>
    </div>
  );
}

function ActionButton({ onClick, icon, children, disabled = false }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className="inline-flex items-center gap-1.5 rounded-lg border border-white/[.09] px-2.5 py-2 text-[10px] text-slate-300 hover:border-indigo-300/25 hover:bg-indigo-400/[.05] disabled:cursor-not-allowed disabled:opacity-40">
      {icon}{children}
    </button>
  );
}

function SceneCard({
  scene, index, sceneCodeStatus, audioStatus, transcriptStatus, renderStatus, operationErrors,
  isVideo, onPlan, onCode, onAudio, onTranscript, onRender, onRetryCode, codeRetrying,
  onCopyCodePrompt, onPasteCode, copyingPrompt, copyDisabled
}) {
  return (
    <article className="rounded-xl border border-white/[.08] bg-black/20 p-4">
      <div className="mb-3 flex items-start gap-3">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-400/10 font-mono text-[10px] text-indigo-200">{String(index + 1).padStart(2, "0")}</span>
        <div className="min-w-0 flex-1">
          <h4 className="truncate text-sm font-semibold text-slate-100">{scene.title || scene.id || `Scene ${index + 1}`}</h4>
          <p className="mt-1 line-clamp-3 text-[11px] leading-5 text-slate-400">{scene.narration || scene.visualDescription || "Scene details are not available yet."}</p>
        </div>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2 text-[10px]">
        <div className="flex items-center justify-between gap-2 rounded-lg bg-white/[.025] px-2 py-1.5"><span className="text-slate-500">Code</span><StatusPill status={sceneCodeStatus} /></div>
        {isVideo && <>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-white/[.025] px-2 py-1.5"><span className="text-slate-500">Audio</span><StatusPill status={audioStatus} /></div>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-white/[.025] px-2 py-1.5"><span className="text-slate-500">Transcript</span><StatusPill status={transcriptStatus} /></div>
          <div className="flex items-center justify-between gap-2 rounded-lg bg-white/[.025] px-2 py-1.5"><span className="text-slate-500">Rendered clip</span><StatusPill status={renderStatus} /></div>
        </>}
      </div>
      {operationErrors.length > 0 && <p className="mb-3 rounded-lg border border-red-300/15 bg-red-400/[.05] p-2 text-[10px] leading-5 text-red-200">{operationErrors.join(" · ")}</p>}
      <div className="flex flex-wrap gap-2">
        <ActionButton onClick={onPlan} icon={<FileText size={13} />}>Scene plan</ActionButton>
        <ActionButton onClick={onCode} disabled={!scene.code} icon={<Code2 size={13} />}>
          {scene.code ? "Code" : "Code pending"}
        </ActionButton>
        {onCopyCodePrompt && <ActionButton
          onClick={onCopyCodePrompt}
          disabled={copyDisabled}
          icon={copyingPrompt ? <LoaderCircle size={13} className="animate-spin" /> : <Copy size={13} />}
        >{copyingPrompt ? "Copying..." : "Copy prompt"}</ActionButton>}
        {onPasteCode && <ActionButton onClick={onPasteCode} icon={<ClipboardPaste size={13} />}>Paste code</ActionButton>}
        {onRetryCode && <ActionButton
          onClick={onRetryCode}
          disabled={sceneCodeStatus === "running" || codeRetrying}
          icon={codeRetrying ? <LoaderCircle size={13} className="animate-spin" /> : <RotateCcw size={13} />}
        >{codeRetrying ? "Retrying code..." : "Retry code"}</ActionButton>}
        {isVideo && <>
          <ActionButton onClick={onAudio} icon={<AudioLines size={13} />}>Audio</ActionButton>
          <ActionButton onClick={onTranscript} icon={<FileText size={13} />}>Transcript</ActionButton>
          <ActionButton onClick={onRender} icon={<Film size={13} />}>Rendered clip</ActionButton>
        </>}
      </div>
    </article>
  );
}

function JsonOutput({ value }) {
  return <pre className="max-h-[60vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-black/30 p-4 font-mono text-[11px] leading-5 text-slate-300">{pretty(value)}</pre>;
}

function PasteScenePlanForm({ onSave }) {
  const [json, setJson] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setFormError("");
    let plan;
    try {
      plan = JSON.parse(json);
    } catch {
      setFormError("Enter valid JSON before saving.");
      return;
    }
    if (!plan || typeof plan !== "object" || Array.isArray(plan)) {
      setFormError("Paste a JSON object containing videoTitle, creativeDirection, and scenes.");
      return;
    }

    setSaving(true);
    try {
      await onSave(plan);
    } catch (error) {
      setFormError(error.message || "Could not save the scene plan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-xs leading-5 text-slate-500">Paste the complete scene-plan JSON object. Saving it replaces this job's prior scene list and media, then automatically restarts narration and downstream stages.</p>
      <textarea
        value={json}
        onChange={event => setJson(event.target.value)}
        rows={16}
        spellCheck="false"
        placeholder={'{\n  "videoTitle": "A short title",\n  "creativeDirection": "Overall visual concept",\n  "scenes": [\n    {\n      "title": "Scene title",\n      "narration": "Exact script excerpt",\n      "visualDescription": "What appears on screen",\n      "animationPlan": "How the scene changes",\n      "duration": 7,\n      "transitionOut": "How the scene concludes"\n    }\n  ]\n}'}
        className="w-full resize-y rounded-xl border border-white/10 bg-black/30 p-3 font-mono text-xs leading-5 text-slate-200 outline-none focus:border-indigo-300/40"
      />
      {formError && <p role="alert" className="rounded-lg border border-red-300/15 bg-red-400/[.05] p-3 text-xs leading-5 text-red-200">{formError}</p>}
      <div className="flex justify-end">
        <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-indigo-400/15 px-4 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-400/20 disabled:cursor-not-allowed disabled:opacity-40">
          {saving && <LoaderCircle size={14} className="animate-spin" />}
          {saving ? "Saving and restarting..." : "Save plan & regenerate audio"}
        </button>
      </div>
    </form>
  );
}

function PasteSceneCodeForm({ scenes, initialSceneId, bulk = false, rerenderOnSave = false, onSave }) {
  const sceneId = initialSceneId || scenes[0]?.id || "";
  const [json, setJson] = useState(() => {
    if (!bulk) {
      return JSON.stringify({ html: "", css: "", javascript: "", designNotes: "" }, null, 2);
    }
    return JSON.stringify(Object.fromEntries(scenes.map(scene => [
      scene.id,
      { html: "", css: "", javascript: "", designNotes: "" }
    ])), null, 2);
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  async function submit(event) {
    event.preventDefault();
    setFormError("");
    let code;
    try {
      code = JSON.parse(json);
    } catch {
      setFormError("Enter valid JSON before saving.");
      return;
    }

    if (!code || typeof code !== "object" || Array.isArray(code)) {
      setFormError("Paste a JSON object.");
      return;
    }

    const fields = ["html", "css", "javascript", "designNotes"];
    if (bulk) {
      const expectedIds = scenes.map(scene => scene.id);
      const missingIds = expectedIds.filter(id => !Object.hasOwn(code, id));
      const unknownIds = Object.keys(code).filter(id => !expectedIds.includes(id));
      if (missingIds.length || unknownIds.length) {
        setFormError([
          missingIds.length ? `Missing scenes: ${missingIds.join(", ")}.` : "",
          unknownIds.length ? `Unknown scenes: ${unknownIds.join(", ")}.` : ""
        ].filter(Boolean).join(" "));
        return;
      }
      const invalidScene = expectedIds.find(id => {
        const output = code[id];
        return !output || typeof output !== "object" || Array.isArray(output)
          || fields.some(field => typeof output[field] !== "string" || !output[field].trim());
      });
      if (invalidScene) {
        setFormError(`Code for ${invalidScene} must include non-empty html, css, javascript, and designNotes strings.`);
        return;
      }
    } else if (fields.some(field => typeof code[field] !== "string" || !code[field].trim())) {
      setFormError("JSON must include non-empty html, css, javascript, and designNotes strings.");
      return;
    }

    setSaving(true);
    try {
      await onSave(bulk ? { codes: code } : { sceneId, code });
    } catch (error) {
      setFormError(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-xs leading-5 text-slate-500">
        {bulk
          ? "Paste one JSON object keyed by every planned scene ID. Each value must contain non-empty html, css, javascript, and designNotes strings."
          : "Paste one JSON object with non-empty html, css, javascript, and designNotes fields."}
        {" "}Saving this output does not call the LLM.
        {rerenderOnSave && " Once every scene has code, the current render is stopped if necessary and rendering restarts with the saved code."}
      </p>
      <textarea
        value={json}
        onChange={event => setJson(event.target.value)}
        rows={14}
        spellCheck="false"
        placeholder={'{\n  "html": "...",\n  "css": "...",\n  "javascript": "...",\n  "designNotes": "..."\n}'}
        className="w-full resize-y rounded-xl border border-white/10 bg-black/30 p-3 font-mono text-xs leading-5 text-slate-200 outline-none focus:border-indigo-300/40"
      />
      {formError && <p role="alert" className="rounded-lg border border-red-300/15 bg-red-400/[.05] p-3 text-xs leading-5 text-red-200">{formError}</p>}
      <div className="flex justify-end">
        <button type="submit" disabled={(!bulk && !sceneId) || saving} className="inline-flex items-center gap-2 rounded-lg bg-indigo-400/15 px-4 py-2 text-xs font-medium text-indigo-200 hover:bg-indigo-400/20 disabled:cursor-not-allowed disabled:opacity-40">
          {saving && <LoaderCircle size={14} className="animate-spin" />}
          {saving ? "Saving..." : "Save scene code"}
        </button>
      </div>
    </form>
  );
}

function ErrorDetails({ error }) {
  if (!error) return null;
  const message = String(error);
  const lostProviderDetail = message.includes("[object Object]");
  return (
    <div className="space-y-2">
      <p className="whitespace-pre-wrap break-words">{message}</p>
      {lostProviderDetail && <p className="text-[11px] text-amber-200">This run saved only the provider error object placeholder, so the detailed message cannot be recovered. Retry this stage to capture the full error.</p>}
    </div>
  );
}

export default function PipelinePage() {
  const [jobs, setJobs] = useState([]);
  const [postFilter, setPostFilter] = useState("");
  const [selected, setSelected] = useState("");
  const [detail, setDetail] = useState(null);
  const [listLoading, setListLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState("");
  const [retrying, setRetrying] = useState("");
  const [cancellingRender, setCancellingRender] = useState(false);
  const [copyingRequestSceneId, setCopyingRequestSceneId] = useState("");
  const [copyingPlanPrompt, setCopyingPlanPrompt] = useState(false);
  const [startingProduction, setStartingProduction] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null);
  const [detailRefresh, setDetailRefresh] = useState(0);

  const visibleJobs = useMemo(
    () => postFilter ? jobs.filter(item => item.post_id === postFilter) : jobs,
    [jobs, postFilter]
  );
  const defaultJob = visibleJobs.find(item => item.kind === "scene") || visibleJobs[0] || null;
  const active = visibleJobs.find(item => `${item.kind}:${item.id}` === selected) || defaultJob;
  const job = detail?.job || null;
  const assets = detail?.assets || [];
  const pipeline = job?.pipeline || {};
  const scenes = useMemo(() => {
    if (!job) return [];
    if (job.kind === "scene") {
      return job.result?.scenes || job.pipeline_data?.scenes || job.pipeline_data?.plan?.scenes || [];
    }
    return Array.isArray(job.scenes) ? job.scenes : [];
  }, [job]);
  const assetByScene = useMemo(() => new Map(assets.map(asset => [`${asset.scene_id || ""}:${asset.asset_type}`, asset])), [assets]);

  const refresh = useCallback(async () => {
    try {
      const query = postFilter ? `?postId=${encodeURIComponent(postFilter)}` : "";
      const response = await fetch(`/api/pipeline${query}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load pipeline.");
      const nextJobs = data.jobs || [];
      setJobs(nextJobs);
      const filteredJobs = postFilter ? nextJobs.filter(item => item.post_id === postFilter) : nextJobs;
      const preferredJob = filteredJobs.find(item => item.kind === "scene") || filteredJobs[0];
      setSelected(current => current && filteredJobs.some(item => `${item.kind}:${item.id}` === current)
        ? current
        : preferredJob ? `${preferredJob.kind}:${preferredJob.id}` : "");
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setListLoading(false);
    }
  }, [postFilter]);

  useEffect(() => {
    setPostFilter(new URLSearchParams(window.location.search).get("postId") || "");
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 5000);
    return () => clearInterval(timer);
  }, [refresh]);

  useEffect(() => {
    if (!active) {
      setDetail(null);
      setDetailLoading(false);
      return undefined;
    }
    let cancelled = false;
    async function loadDetail() {
      if (!detail) setDetailLoading(true);
      try {
        const response = await fetch(`/api/pipeline/${active.kind}/${encodeURIComponent(active.id)}`, { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load execution details.");
        if (!cancelled) {
          setDetail(data);
          setDetailError("");
        }
      } catch (err) {
        if (!cancelled) setDetailError(err.message);
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    }
    setDetail(null);
    loadDetail();
    const timer = setInterval(loadDetail, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [active?.kind, active?.id, detailRefresh]);

  function stageStatus(key) {
    const saved = pipeline[key]?.status;
    if (saved) return saved;
    if (job?.stage === key) {
      if (job.status === "failed") return "failed";
      if (job.status === "completed") return "completed";
      return "running";
    }
    return "pending";
  }

  function sceneCodeStatus(scene) {
    const saved = (job?.kind === "scene" ? linkedVideoJob?.pipeline : pipeline)?.[`scene_code_${scene.id}`]?.status;
    if (saved) return saved;
    if (scene.code || job?.pipeline_data?.sceneCode?.[scene.id]) return "completed";
    const status = job?.kind === "scene" ? linkedVideoJob?.pipeline?.scene_code?.status : stageStatus("scene_code");
    return status === "running" ? "running" : "pending";
  }

  function assetStatus(asset, parentStatus) {
    if (asset?.url) return "completed";
    if (parentStatus === "running" || parentStatus === "failed") return parentStatus;
    return "pending";
  }

  function transcriptStatus(scene, asset) {
    const saved = pipeline[`whisper_transcription_${scene.id}`]?.status;
    if (saved) return saved;
    if (asset?.metadata) return "completed";
    return stageStatus("whisper_transcription") === "running" || stageStatus("whisper_transcription") === "failed"
      ? stageStatus("whisper_transcription")
      : "pending";
  }

  function showModal(title, content) {
    setModal({ title, content });
  }

  async function copyLlmRequest(sceneId = null) {
    if (!job) return;
    const requestKey = sceneId || "all";
    setCopyingRequestSceneId(requestKey);
    setNotice("");
    setError("");
    try {
      const query = sceneId ? `?sceneId=${encodeURIComponent(sceneId)}` : "";
      const base = job.kind === "video" ? `/api/jobs/${encodeURIComponent(job.id)}/scene-code` : `/api/generate/${encodeURIComponent(job.id)}/scene-code`;
      const response = await fetch(`${base}${query}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not build the LLM request.");
      await navigator.clipboard.writeText(JSON.stringify(data.request, null, 2));
      setNotice(sceneId
        ? `LLM request body copied for ${sceneId}. Credentials are not included.`
        : "All-scenes LLM request body copied. Credentials are not included.");
    } catch (error) {
      setError(error.message || "Could not copy the LLM request.");
    } finally {
      setCopyingRequestSceneId("");
    }
  }

  async function copyScenePlanPrompt() {
    if (!job || job.kind !== "video") return;
    setCopyingPlanPrompt(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/generate/prompt", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ script: job.script, settings: job.settings || {} })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not build the scene-planning request.");
      await navigator.clipboard.writeText(JSON.stringify(data.request, null, 2));
      setNotice("Scene-planning request body copied. It includes the prompt and JSON schema, but not the API key.");
    } catch (error) {
      setError(error.message || "Could not copy the scene-planning request.");
    } finally {
      setCopyingPlanPrompt(false);
    }
  }

  async function saveManualScenePlan(plan) {
    if (!job || job.kind !== "video") throw new Error("Select a video job first.");
    const response = await fetch(`/api/jobs/${encodeURIComponent(job.id)}/scene-plan`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ plan })
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not save the updated scene plan.");
    setNotice(`Updated the plan for ${data.scenes} scenes. Existing assets were cleared and narration is regenerating.`);
    setModal(null);
    await refresh();
    setDetailRefresh(value => value + 1);
  }

  function showPasteScenePlan() {
    showModal("Paste updated scene plan JSON", (
      <PasteScenePlanForm onSave={saveManualScenePlan} />
    ));
  }

  async function saveManualSceneCode(payload) {
    if (!job) throw new Error("Select a video job first.");
    const base = job.kind === "video" ? `/api/jobs/${encodeURIComponent(job.id)}/scene-code` : `/api/generate/${encodeURIComponent(job.id)}/scene-code`;
    const response = await fetch(base, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload)
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not save scene code.");
    setNotice(data.rerenderQueued
      ? `Manually saved code for ${data.sceneIds.length} scenes and restarted rendering with your replacement.`
      : payload.codes
        ? `Manually saved code for ${Object.keys(payload.codes).length} scenes.`
        : `Manually saved code for ${payload.sceneId}.`);
    setModal(null);
    await refresh();
    setDetailRefresh(value => value + 1);
  }

  function showPasteSceneCode(sceneId = null) {
    showModal(sceneId ? "Paste scene code JSON" : "Paste all-scenes code JSON", (
      <PasteSceneCodeForm
        scenes={scenes}
        initialSceneId={sceneId}
        bulk={!sceneId}
        rerenderOnSave={job.kind === "video"}
        onSave={saveManualSceneCode}
      />
    ));
  }

  function showScript() {
    showModal("Provided script", job?.script
      ? <pre className="max-h-[65vh] overflow-auto whitespace-pre-wrap text-sm leading-7 text-slate-300">{job.script}</pre>
      : <p className="text-sm text-slate-500">The script is not available for this execution.</p>);
  }

  function showPlan() {
    const plan = job?.kind === "scene"
      ? job.result || job.pipeline_data?.plan
      : {
          videoTitle: job?.title,
          creativeDirection: job?.settings?.creativeDirection,
          settings: job?.settings,
          scenes
        };
    const planError = pipeline.script_analysis?.error || (job?.stage === "script_analysis" && job.status === "failed" ? job.error : null);
    showModal("Scene plan", (
      <div className="space-y-4">
        {planError && <div className="rounded-xl border border-red-300/15 bg-red-400/[.05] p-3 text-xs leading-5 text-red-200"><h3 className="mb-1 font-semibold">Scene planning failed</h3><ErrorDetails error={planError} /></div>}
        {plan
          ? <div className="space-y-4">
          <div className="rounded-xl border border-white/[.08] bg-black/20 p-4">
            <h3 className="font-semibold text-slate-100">{plan.videoTitle || job?.title || "Untitled video"}</h3>
            {plan.creativeDirection && <p className="mt-2 text-xs leading-5 text-slate-400">{plan.creativeDirection}</p>}
            <p className="mt-2 text-[10px] text-slate-500">{scenes.length} scenes · {plan.settings?.width || job?.settings?.width || "?"}×{plan.settings?.height || job?.settings?.height || "?"}</p>
          </div>
          {scenes.map((scene, index) => (
            <article key={scene.id || index} className="rounded-xl border border-white/[.08] bg-black/20 p-4">
              <h4 className="text-sm font-semibold text-slate-100">{String(index + 1).padStart(2, "0")} · {scene.title || scene.id}</h4>
              <p className="mt-2 text-xs leading-5 text-slate-300">{scene.narration}</p>
              <p className="mt-3 text-[10px] uppercase tracking-wider text-slate-500">Visual direction</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">{scene.visualDescription}</p>
              <p className="mt-3 text-[10px] uppercase tracking-wider text-slate-500">Animation and transition</p>
              <p className="mt-1 text-xs leading-5 text-slate-400">{scene.animationPlan}</p>
              {scene.transitionOut && <p className="mt-2 text-xs text-slate-500">Transition out: {scene.transitionOut}</p>}
            </article>
          ))}
            </div>
          : <p className="text-sm text-slate-500">Scene plan has not been generated yet.</p>}
      </div>
    ));
  }

  function showScenePlan(scene, index) {
    showModal(`Scene ${String(index + 1).padStart(2, "0")} · ${scene.title || scene.id}`, (
      <div className="space-y-4">
        <div><h3 className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Narration</h3><p className="whitespace-pre-wrap text-sm leading-6 text-slate-300">{scene.narration || "Not available yet."}</p></div>
        <div><h3 className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Visual direction</h3><p className="text-sm leading-6 text-slate-300">{scene.visualDescription || "Not available yet."}</p></div>
        <div><h3 className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Animation plan</h3><p className="text-sm leading-6 text-slate-300">{scene.animationPlan || "Not available yet."}</p></div>
        <div className="text-xs text-slate-500">Duration: {scene.duration || "—"} seconds{scene.transitionOut ? ` · Transition: ${scene.transitionOut}` : ""}</div>
      </div>
    ));
  }

  function showCode(scene) {
    const code = scene.code || job?.pipeline_data?.sceneCode?.[scene.id];
    showModal(`Generated code · ${scene.title || scene.id}`, code
      ? <div className="space-y-4">
          {["html", "css", "javascript", "designNotes"].map(key => (
            <section key={key}>
              <h3 className="mb-2 text-[10px] uppercase tracking-wider text-slate-500">{key === "designNotes" ? "Design notes" : key}</h3>
              <pre className="max-h-[45vh] overflow-auto whitespace-pre-wrap break-words rounded-xl bg-black/30 p-3 font-mono text-[11px] leading-5 text-slate-300">{code[key] || "No output."}</pre>
            </section>
          ))}
        </div>
      : <p className="text-sm text-slate-500">Code generation has not completed for this scene.</p>);
  }

  function showAudio(scene, audio) {
    showModal(`Narration audio · ${scene.title || scene.id}`, audio?.url
      ? <div className="space-y-4">
          <audio controls preload="none" src={audio.url} className="w-full" />
          <p className="text-xs text-slate-400">Duration: {audio.metadata?.duration ?? "Unknown"} seconds · Size: {audio.metadata?.size_bytes ?? "Unknown"} bytes</p>
          <a href={audio.url} target="_blank" rel="noreferrer" className="text-xs text-indigo-300 hover:text-indigo-200">Open audio asset</a>
        </div>
      : <p className="text-sm text-slate-500">Narration audio is not available yet.</p>);
  }

  function showTranscript(scene, transcript) {
    showModal(`Whisper transcript · ${scene.title || scene.id}`, transcript?.metadata
      ? <div className="space-y-4">
          <p className="whitespace-pre-wrap text-sm leading-6 text-slate-300">{transcript.metadata.text || "No transcript text."}</p>
          <div className="text-xs text-slate-500">{transcript.metadata.words?.length || 0} word timings · {transcript.metadata.segments?.length || 0} segments</div>
          {transcript.metadata.words?.length > 0 && <details>
            <summary className="cursor-pointer text-xs text-indigo-300">View word-level timestamps</summary>
            <div className="mt-2"><JsonOutput value={transcript.metadata.words} /></div>
          </details>}
          {transcript.metadata.segments?.length > 0 && <details>
            <summary className="cursor-pointer text-xs text-indigo-300">View transcript segments</summary>
            <div className="mt-2"><JsonOutput value={transcript.metadata.segments} /></div>
          </details>}
        </div>
      : <p className="text-sm text-slate-500">Transcript is not available yet.</p>);
  }

  function showRendered(scene, rendered) {
    showModal(`Rendered scene · ${scene.title || scene.id}`, rendered?.url
      ? <div className="space-y-4">
          <video controls preload="metadata" src={rendered.url} className="max-h-[65vh] w-full rounded-xl bg-black" />
          <p className="text-xs text-slate-400">Duration: {rendered.metadata?.duration ?? "Unknown"} seconds · {rendered.metadata?.width || "?"}×{rendered.metadata?.height || "?"} · {rendered.metadata?.bytes ?? "Unknown"} bytes</p>
        </div>
      : <p className="text-sm text-slate-500">This scene has not been rendered yet.</p>);
  }

  function showStage(title, key) {
    const stage = pipeline[key];
    showModal(title, stage
      ? <div className="space-y-4">
          {stage.label && <p className="text-sm text-slate-300">{stage.label}</p>}
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-500">
            {stage.startedAt && <span>Started: {time(stage.startedAt)}</span>}
            {stage.completedAt && <span>Completed: {time(stage.completedAt)}</span>}
            {stage.sceneCount != null && <span>Scenes: {stage.sceneCount}</span>}
          </div>
          {stage.error && <div className="rounded-xl border border-red-300/15 bg-red-400/[.05] p-3 text-xs text-red-200"><ErrorDetails error={stage.error} /></div>}
          {key === "modal_render" && job?.progress && <JsonOutput value={job.progress} />}
          {!stage.error && <JsonOutput value={stage} />}
        </div>
      : <p className="text-sm text-slate-500">This stage has not started yet.</p>);
  }

  function openProductionStage(title) {
    if (linkedVideoJobId) {
      setSelected(`video:${linkedVideoJobId}`);
      return;
    }
    showModal(title, <p className="text-sm leading-6 text-slate-400">This stage starts after you launch video production. Use the button in the Kokoro audio step to start audio generation, per-scene transcription, rendering, and final assembly.</p>);
  }

  function showFinalVideo() {
    const finalUrl = job?.result?.finalUrl || assetByScene.get(":final_video")?.url;
    showModal("Final video", finalUrl
      ? <div className="space-y-4">
          <video controls preload="metadata" src={finalUrl} className="max-h-[65vh] w-full rounded-xl bg-black" />
          <a href={finalUrl} target="_blank" rel="noreferrer" className="text-xs text-indigo-300 hover:text-indigo-200">Open final video</a>
        </div>
      : <p className="text-sm text-slate-500">The final video is not available yet.</p>);
  }

  async function retry(step, sceneId) {
    if (!job) return;
    const retryKey = sceneId ? `scene_code:${sceneId}` : step;
    setRetrying(retryKey);
    setNotice("");
    setError("");
    try {
      const path = job.kind === "scene" ? `/api/generate/${job.id}/retry` : `/api/jobs/${job.id}/retry`;
      const response = await fetch(path, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ step, ...(sceneId ? { sceneId } : {}) })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not retry this stage.");
      setNotice(sceneId
        ? `Started code generation for "${sceneId}".`
        : `Started a new workflow from "${step.replaceAll("_", " ")}".`);
      await refresh();
      setDetailRefresh(value => value + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setRetrying("");
    }
  }

  async function cancelRender() {
    if (!job || job.kind !== "video") return;
    setCancellingRender(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch(`/api/jobs/${job.id}/cancel`, { method: "POST" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not cancel the render.");
      setNotice(data.status === "completed"
        ? "The render completed before it could be cancelled. Finish the saved render to complete the workflow."
        : "Modal rendering cancelled. You can retry the render stage.");
      await refresh();
      setDetailRefresh(value => value + 1);
    } catch (err) {
      setError(err.message || "Could not cancel the render.");
    } finally {
      setCancellingRender(false);
    }
  }

  const planStatus = job?.kind === "scene"
    ? stageStatus("script_analysis")
    : scenes.length ? "completed" : "pending";
  const linkedVideoJobId = job?.kind === "scene" ? job.pipeline_data?.videoJobId : null;
  const linkedVideoJob = linkedVideoJobId
    ? visibleJobs.find(item => item.kind === "video" && item.id === linkedVideoJobId)
    : null;
  function linkedStageStatus(key) {
    const saved = linkedVideoJob?.pipeline?.[key]?.status;
    if (saved) return saved;
    if (linkedVideoJob?.stage === key) {
      if (linkedVideoJob.status === "failed") return "failed";
      if (linkedVideoJob.status === "completed") return "completed";
      return "running";
    }
    return "pending";
  }
  const downstreamStages = ["kokoro_audio", "whisper_transcription", "scene_code", "modal_submission", "modal_render", "finalize"];
  const overallStages = job?.kind === "scene"
    ? ["script_analysis", ...downstreamStages]
    : downstreamStages;
  const stageProgressStatus = key => job?.kind === "scene" && downstreamStages.includes(key)
    ? linkedStageStatus(key)
    : stageStatus(key);
  const completedStages = overallStages.filter(key => stageProgressStatus(key) === "completed").length;
  const percent = overallStages.length ? Math.round(completedStages / overallStages.length * 100) : 0;
  const topCodeStatus = stageStatus("scene_code");
  const audioStatus = stageStatus("kokoro_audio");
  const transcriptStatusOverall = stageStatus("whisper_transcription");
  const activeVideoWorkflow = ["running", "queued", "cancel_requested"].includes(job?.status);
  const canManuallySaveCode = transcriptStatusOverall === "completed"
    && (!activeVideoWorkflow || pipeline.scene_code?.status === "completed");
  const submissionStatus = stageStatus("modal_submission");
  const renderStatusOverall = stageStatus("modal_render");
  const finalStatus = stageStatus("finalize");
  const canFinishSavedRender = job?.kind === "video" && job.status === "completed" &&
    Boolean(job.result?.finalUrl) && finalStatus !== "completed";
  const canRetry = (key, status) => status === "failed" || status === "cancelled" || status === "completed" || (status === "pending" && job?.status === "failed" && job?.stage === key);

  async function startVideoProduction() {
    if (!job || job.kind !== "scene") return;
    setStartingProduction(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sceneGenerationJobId: job.id })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not start video production.");
      setNotice(data.reused
        ? `Opened existing video-production workflow ${data.jobId}.`
        : `Started audio, transcription, timed scene-code, and rendering workflow ${data.jobId}.`);
      await refresh();
      setSelected(`video:${data.jobId}`);
      setDetailRefresh(value => value + 1);
    } catch (error) {
      setError(error.message || "Could not start video production.");
    } finally {
      setStartingProduction(false);
    }
  }

  return (
    <main className="mx-auto min-h-screen max-w-[1500px] px-5 py-7 md:px-8 md:py-10">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-300/20 bg-indigo-400/10 text-indigo-200"><Film size={22} /></div>
          <div><div className="text-lg font-bold">FrameForge <span className="text-indigo-300">AI</span></div><div className="text-xs text-slate-500">Production control center</div></div>
        </div>
        <nav className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-1 text-xs">
          <Link href="/" className="rounded-lg px-4 py-2 text-slate-400 hover:bg-white/[0.06]">Studio</Link>
          <Link href="/pipeline" className="rounded-lg bg-indigo-400/15 px-4 py-2 font-semibold text-indigo-200">Pipeline</Link>
          <Link href="/settings" className="rounded-lg px-4 py-2 text-slate-400 hover:bg-white/[0.06]">Settings</Link>
        </nav>
      </header>

      <section className="mb-7">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-indigo-300"><GitBranch size={14} /> Workflow map</div>
        <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">{postFilter ? active?.post_title || "Post workflow" : "Execution pipeline"}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          {postFilter
            ? "This Post contains its script, scene plan, narration, timed scene code, render progress, and final video."
            : "Follow an execution from its script through scene planning, per-scene work, and final video. Select a step or scene action to inspect its saved output."}
        </p>
        {postFilter && <Link href="/" className="mt-3 inline-flex text-xs text-indigo-300 hover:text-indigo-200">← All Posts</Link>}
      </section>

      {notice && <div className="mb-4 rounded-xl border border-emerald-300/20 bg-emerald-400/[.07] p-3 text-sm text-emerald-200">{notice}</div>}
      {error && <div className="mb-4 rounded-xl border border-red-300/20 bg-red-400/[.07] p-3 text-sm text-red-200">{error}</div>}

      <div className="grid items-start gap-5 lg:grid-cols-[330px_minmax(0,1fr)]">
        <aside className="panel rounded-2xl p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold">Executions</h2>
            <button type="button" onClick={refresh} className="rounded-lg p-2 text-slate-400 hover:bg-white/[.06]" title="Refresh executions"><RefreshCw size={15} /></button>
          </div>
          {listLoading ? <div className="flex items-center gap-2 p-5 text-sm text-slate-500"><LoaderCircle size={16} className="animate-spin" /> Loading executions...</div> :
            visibleJobs.length === 0 ? <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-500">{postFilter ? "No workflow stages have been created for this Post yet." : "No executions yet. Create a Post in Studio to start."}</div> :
              <div className="space-y-2">{visibleJobs.map(item => {
                const key = `${item.kind}:${item.id}`;
                const isSelected = (selected || `${defaultJob?.kind}:${defaultJob?.id}`) === key;
                return (
                  <button key={key} type="button" onClick={() => setSelected(key)} className={`w-full rounded-xl border p-3 text-left transition ${isSelected ? "border-indigo-300/30 bg-indigo-400/[.09]" : "border-white/[.07] bg-black/10 hover:bg-white/[.035]"}`}>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-[10px] uppercase tracking-wider text-slate-500">{item.kind === "scene" ? "Scene generation" : "Video production"}</span>
                      <StatusPill status={item.status} />
                    </div>
                    <div className="truncate text-xs font-medium text-slate-200">{item.title || item.id}</div>
                    <div className="mt-1 truncate font-mono text-[10px] text-slate-600">{item.id}</div>
                    <div className="mt-2 text-[10px] text-slate-500">{time(item.updated_at)}</div>
                  </button>
                );
              })}</div>}
        </aside>

        <section className="panel min-h-[540px] rounded-2xl p-5 md:p-7">
          {!active ? (
            <div className="flex min-h-[450px] flex-col items-center justify-center text-center"><Activity size={30} className="mb-3 text-slate-600" /><p className="text-sm text-slate-400">Select an execution to see its flow.</p></div>
          ) : detailLoading && !job ? (
            <div className="flex min-h-[450px] items-center justify-center gap-2 text-sm text-slate-400"><LoaderCircle size={17} className="animate-spin" /> Loading execution details...</div>
          ) : detailError && !job ? (
            <div className="rounded-xl border border-red-300/20 bg-red-400/[.06] p-4 text-sm text-red-200">{detailError}</div>
          ) : job ? (
            <>
              <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">{job.kind === "scene" ? "Scene generation" : "Video production"}</div>
                  {job.post_title && <p className="mb-1 text-xs text-indigo-200">Post · {job.post_title}</p>}
                  <h2 className="break-all text-lg font-semibold">{job.title || job.result?.videoTitle || job.id}</h2>
                  <p className="mt-1 font-mono text-[10px] text-slate-500">{job.id} · Updated {time(job.updated_at)}</p>
                </div>
                <div className="min-w-32 rounded-xl border border-white/10 px-3 py-2 text-right">
                  <div className="text-xl font-semibold tabular-nums">{percent}%</div>
                  <div className="text-[10px] text-slate-500">{completedStages} of {overallStages.length} main stages complete</div>
                </div>
              </div>
              <div className="mb-7 h-2 overflow-hidden rounded-full bg-white/[.06]"><div className="h-full rounded-full bg-gradient-to-r from-indigo-400 to-cyan-300 transition-all" style={{ width: `${percent}%` }} /></div>
              {detailError && <p className="mb-4 text-xs text-amber-200">{detailError} Showing the last loaded details.</p>}

              <div className="max-w-4xl">
                <FlowNode index={1} title="Script provided" description={`${job.script?.length || 0} characters · click to read the full script`} status={job.script ? "completed" : "failed"} onOpen={showScript} />
                <Connector />
                <FlowNode
                  index={2}
                  title={job.kind === "scene" ? "Scene plan" : "Prepared scene plan"}
                  description={job.kind === "scene" ? `${scenes.length} scenes planned from the script` : `${scenes.length} prepared scenes for this video job`}
                  status={planStatus}
                  onOpen={showPlan}
                  error={job.kind === "scene" ? pipeline.script_analysis?.error : null}
                  onRetry={job.kind === "scene" && canRetry("script_analysis", planStatus) ? () => retry("script_analysis") : null}
                  retrying={retrying === "script_analysis"}
                >
                  {job.kind === "video" && (
                    <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[.07] pt-4">
                      <ActionButton
                        onClick={copyScenePlanPrompt}
                        disabled={copyingPlanPrompt}
                        icon={copyingPlanPrompt ? <LoaderCircle size={13} className="animate-spin" /> : <Copy size={13} />}
                      >
                        {copyingPlanPrompt ? "Copying..." : "Copy system prompt"}
                      </ActionButton>
                      <ActionButton
                        onClick={showPasteScenePlan}
                        disabled={["running", "queued", "cancel_requested"].includes(job.status)}
                        icon={<ClipboardPaste size={13} />}
                      >
                        Paste scene plans
                      </ActionButton>
                      <p className="basis-full text-[10px] leading-5 text-slate-500">Saving a revised plan replaces the existing audio, transcripts, code, and render assets, then restarts production from narration.</p>
                    </div>
                  )}
                </FlowNode>

                {job.kind === "scene" ? (
                  <>
                    <Connector />
                    <FlowNode
                      index={3}
                      title="Generate audio with Kokoro"
                      description={`Generate narration audio for ${scenes.length} scenes`}
                      status={linkedStageStatus("kokoro_audio")}
                      onOpen={() => openProductionStage("Kokoro audio")}
                      error={linkedVideoJob?.pipeline?.kokoro_audio?.error}
                    >
                      <div className="mt-3 flex flex-wrap items-center gap-3">
                        {linkedVideoJobId ? (
                          <ActionButton onClick={() => setSelected(`video:${linkedVideoJobId}`)} icon={<Play size={13} />}>Open video production</ActionButton>
                        ) : (
                          <ActionButton
                            onClick={startVideoProduction}
                            disabled={startingProduction}
                            icon={startingProduction ? <LoaderCircle size={13} className="animate-spin" /> : <Play size={13} />}
                          >
                            {startingProduction ? "Starting production..." : "Start audio, transcription, scene code & rendering"}
                          </ActionButton>
                        )}
                      </div>
                    </FlowNode>
                    <Connector />
                    <FlowNode
                      index={4}
                      title="Transcribe each scene with Whisper"
                      description={`Create word timings for narration in all ${scenes.length} scenes`}
                      status={linkedStageStatus("whisper_transcription")}
                      onOpen={() => openProductionStage("Whisper transcription")}
                      error={linkedVideoJob?.pipeline?.whisper_transcription?.error}
                    />
                    <Connector />
                    <FlowNode
                      index={5}
                      title="Generate scene code"
                      description="Use the actual narration duration and Whisper word timings to generate each scene"
                      status={linkedStageStatus("scene_code")}
                      onOpen={() => openProductionStage("Timed scene code")}
                      error={linkedVideoJob?.pipeline?.scene_code?.error}
                    >
                      {!linkedVideoJobId && <p className="mt-3 text-[10px] leading-5 text-slate-500">This starts after audio and transcription. Start production above to generate timing-aware scene code.</p>}
                      {linkedVideoJobId && <ActionButton onClick={() => setSelected(`video:${linkedVideoJobId}`)} icon={<Play size={13} />}>Open video production</ActionButton>}
                    </FlowNode>
                    <Connector />
                    <FlowNode
                      index={6}
                      title="Submit scenes to the renderer"
                      description="Send scene code, audio, transcripts, and settings to Modal"
                      status={linkedStageStatus("modal_submission")}
                      onOpen={() => openProductionStage("Renderer submission")}
                      error={linkedVideoJob?.pipeline?.modal_submission?.error}
                    />
                    <Connector />
                    <FlowNode
                      index={7}
                      title="Render clips and assemble the video"
                      description="Render each scene and merge the clips into a final video"
                      status={linkedStageStatus("modal_render")}
                      onOpen={() => openProductionStage("Modal rendering")}
                      error={linkedVideoJob?.pipeline?.modal_render?.error}
                    />
                    <Connector />
                    <FlowNode
                      index={8}
                      title="Finalize and save video"
                      description="Save the final MP4 and mark production complete"
                      status={linkedStageStatus("finalize")}
                      onOpen={() => openProductionStage("Finalize video")}
                      error={linkedVideoJob?.pipeline?.finalize?.error}
                    />
                    <Connector />
                  </>
                ) : (
                  <>
                    <Connector />
                    <FlowNode
                      index={3}
                      title="Generate narration audio"
                      description={`${assets.filter(asset => asset.asset_type === "audio" && asset.url).length} of ${scenes.length} scene audio files available`}
                      status={audioStatus}
                      onOpen={() => showStage("Kokoro narration", "kokoro_audio")}
                      error={pipeline.kokoro_audio?.error}
                      onRetry={canRetry("kokoro_audio", audioStatus) ? () => retry("kokoro_audio") : null}
                      retrying={retrying === "kokoro_audio"}
                    />
                    <Connector />
                    <FlowNode
                      index={4}
                      title="Transcribe narration"
                      description={`${assets.filter(asset => asset.asset_type === "transcript").length} of ${scenes.length} scene transcripts available`}
                      status={transcriptStatusOverall}
                      onOpen={() => showStage("Whisper transcription", "whisper_transcription")}
                      error={pipeline.whisper_transcription?.error}
                      onRetry={canRetry("whisper_transcription", transcriptStatusOverall) ? () => retry("whisper_transcription") : null}
                      retrying={retrying === "whisper_transcription"}
                    />
                    <Connector />
                    <FlowNode
                      index={5}
                      title="Generate timed scene code"
                      description="Use each narration duration and Whisper word timings to generate the scene implementations"
                      status={topCodeStatus}
                      onOpen={() => showStage("Timed scene code generation", "scene_code")}
                      error={pipeline.scene_code?.error}
                      onRetry={!["running", "queued", "cancel_requested"].includes(job.status) && canRetry("scene_code", topCodeStatus)
                        ? () => retry("scene_code")
                        : null}
                      retrying={retrying === "scene_code"}
                    >
                      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[.07] pt-4">
                        <ActionButton
                          onClick={() => copyLlmRequest()}
                          disabled={transcriptStatusOverall !== "completed" || !!copyingRequestSceneId}
                          icon={copyingRequestSceneId === "all" ? <LoaderCircle size={13} className="animate-spin" /> : <Copy size={13} />}
                        >
                          {copyingRequestSceneId === "all" ? "Copying..." : "Copy all-scenes prompt"}
                        </ActionButton>
                        <ActionButton
                          onClick={() => showPasteSceneCode()}
                          disabled={!canManuallySaveCode}
                          icon={<ClipboardPaste size={13} />}
                        >
                          Paste all-scenes JSON
                        </ActionButton>
                        <p className="basis-full text-[10px] leading-5 text-slate-500">The prompt includes measured narration duration and Whisper timings for every scene. Replacing completed scene code cancels any in-progress render and restarts it with your pasted code. The API key is never copied.</p>
                      </div>
                    </FlowNode>
                    <Connector />
                    <FlowNode
                      index={6}
                      title="Submit render to Modal"
                      description="Send scene code, narration audio, transcripts, and render settings to the renderer"
                      status={submissionStatus}
                      onOpen={() => showStage("Modal submission", "modal_submission")}
                      error={pipeline.modal_submission?.error}
                      onRetry={canRetry("modal_submission", submissionStatus) ? () => retry("modal_submission") : null}
                      retrying={retrying === "modal_submission"}
                    />
                    <Connector />
                    <FlowNode
                      index={7}
                      title="Render scenes and assemble video"
                      description={`${job.progress?.completedScenes ?? 0} of ${job.progress?.totalScenes ?? scenes.length} scenes rendered${job.progress?.currentScene ? ` · current: ${job.progress.currentScene}` : ""}${job.stage ? ` · ${job.stage.replaceAll("_", " ")}` : ""}${job.progress?.percentage != null ? ` (${job.progress.percentage}%)` : ""}`}
                      status={renderStatusOverall}
                      onOpen={() => showStage("Modal rendering", "modal_render")}
                      error={pipeline.modal_render?.error}
                      onRetry={canRetry("modal_render", renderStatusOverall) ? () => retry("modal_render") : null}
                      onCancel={renderStatusOverall === "running" &&
                        ["running", "cancel_requested"].includes(job.status) && Boolean(job.modal_call_id)
                        ? cancelRender
                        : null}
                      cancelling={cancellingRender}
                      retrying={retrying === "modal_render"}
                    />
                    <Connector />
                    <FlowNode
                      index={8}
                      title="Finalize and save video"
                      description={job.result?.finalUrl ? "Final video is ready in Cloudflare R2" : "Save the final result and mark the video job complete"}
                      status={finalStatus}
                      onOpen={showFinalVideo}
                      error={pipeline.finalize?.error}
                      onRetry={canFinishSavedRender || canRetry("finalize", finalStatus) ? () => retry("finalize") : null}
                      retryLabel={canFinishSavedRender ? "Finish saved render" : undefined}
                      retrying={retrying === "finalize"}
                    />
                  </>
                )}

                <Connector />
                <section className="ml-[52px] rounded-2xl border border-indigo-300/15 bg-indigo-400/[.035] p-4 md:p-5">
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">Scene-by-scene operations</h3>
                      <p className="mt-1 text-xs text-slate-500">{scenes.length} scenes · select an action to inspect its saved output</p>
                    </div>
                    {job.kind === "video" && job.result?.finalUrl && <ActionButton onClick={showFinalVideo} icon={<Play size={13} />}>Final video</ActionButton>}
                  </div>
                  {scenes.length ? (
                    <div className="grid gap-3 xl:grid-cols-2">
                      {scenes.map((scene, index) => {
                        const audio = assetByScene.get(`${scene.id}:audio`);
                        const transcript = assetByScene.get(`${scene.id}:transcript`);
                        const rendered = assetByScene.get(`${scene.id}:rendered_scene`);
                        const codeStatus = sceneCodeStatus(scene);
                        const sceneTranscriptStatus = transcriptStatus(scene, transcript);
                        const codeTimingReady = job.kind === "video" && sceneTranscriptStatus === "completed";
                        const manualCodeAvailable = codeTimingReady && canManuallySaveCode;
                        const codeError = pipeline[`scene_code_${scene.id}`]?.error;
                        const transcriptError = pipeline[`whisper_transcription_${scene.id}`]?.error;
                        const renderErrorCandidate = pipeline.modal_render?.error || job.error || "";
                        const compPattern = `composition-${String(index + 1).padStart(3, "0")}`;
                        const renderSceneError = typeof renderErrorCandidate === "string"
                          && (renderErrorCandidate.includes(scene.id) || renderErrorCandidate.includes(compPattern))
                          ? renderErrorCandidate.split("\n")[0]
                          : null;
                        const operationErrors = [
                          codeError && `Code: ${codeError}`,
                          transcriptError && `Transcript: ${transcriptError}`,
                          renderSceneError && `Render: ${renderSceneError}`
                        ].filter(Boolean);
                        return (
                          <SceneCard
                            key={scene.id || index}
                            scene={scene}
                            index={index}
                            sceneCodeStatus={codeStatus}
                            audioStatus={assetStatus(audio, audioStatus)}
                            transcriptStatus={sceneTranscriptStatus}
                            renderStatus={assetStatus(rendered, renderStatusOverall)}
                            operationErrors={operationErrors}
                            isVideo={job.kind === "video"}
                            onPlan={() => showScenePlan(scene, index)}
                            onCode={() => showCode(scene)}
                            onCopyCodePrompt={job.kind === "video" ? () => copyLlmRequest(scene.id) : null}
                            onPasteCode={manualCodeAvailable ? () => showPasteSceneCode(scene.id) : null}
                            copyingPrompt={copyingRequestSceneId === scene.id}
                            copyDisabled={!!copyingRequestSceneId || !codeTimingReady}
                            onRetryCode={job.kind === "video" && !["running", "queued", "cancel_requested"].includes(job.status)
                              ? () => retry("scene_code", scene.id)
                              : null}
                            codeRetrying={retrying === `scene_code:${scene.id}`}
                            onAudio={() => showAudio(scene, audio)}
                            onTranscript={() => showTranscript(scene, transcript)}
                            onRender={() => showRendered(scene, rendered)}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <p className="rounded-xl border border-dashed border-white/10 p-5 text-center text-xs text-slate-500">Scenes will appear here after the scene plan is created.</p>
                  )}
                </section>
              </div>
              {job.error && <div className="mt-6 rounded-xl border border-red-300/20 bg-red-400/[.06] p-3 text-xs leading-5 text-red-200"><strong>Execution error:</strong><div className="mt-1"><ErrorDetails error={job.error} /></div></div>}
              <div className="mt-6 border-t border-white/[.07] pt-4 text-[10px] text-slate-600">Workflow ID: {job.workflow_id || "Pending assignment"} · Refreshes automatically</div>
            </>
          ) : null}
        </section>
      </div>

      {modal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4" onMouseDown={event => { if (event.target === event.currentTarget) setModal(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="pipeline-modal-title" className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-[#0d1220] shadow-2xl">
            <header className="flex items-center justify-between gap-4 border-b border-white/[.08] px-5 py-4">
              <h2 id="pipeline-modal-title" className="text-sm font-semibold text-slate-100">{modal.title}</h2>
              <button type="button" onClick={() => setModal(null)} aria-label="Close dialog" className="rounded-lg p-2 text-slate-400 hover:bg-white/[.06]"><X size={17} /></button>
            </header>
            <div className="max-h-[calc(90vh-65px)] overflow-auto p-5">{modal.content}</div>
          </section>
        </div>
      )}
    </main>
  );
}
