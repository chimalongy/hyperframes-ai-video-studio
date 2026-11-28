"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Aperture, KeyRound, Clapperboard, WandSparkles, Film, Code2,
  Play, Download, ChevronDown, ChevronUp, LoaderCircle, CheckCircle2,
  AlertCircle, Clock3, Layers3, Settings2, Eye, EyeOff, RefreshCw
} from "lucide-react";

const DEFAULT_SCRIPT = `Artificial intelligence does not need a traditional database to remember information. Instead, some AI systems convert information into numerical representations called vectors.

Imagine taking a paragraph and translating its meaning into a long list of numbers. Those numbers position the information inside a mathematical space. Similar ideas end up closer together, while unrelated ideas are farther apart.

When a user asks a question, the system converts that question into another vector. It then searches for nearby vectors to find information with related meaning.

This approach is called vector search. It allows an AI system to retrieve relevant information based on meaning rather than matching exact keywords.

The result is a different way of organizing and retrieving knowledge: one where relationships between ideas become just as important as the original text.`;

export default function Home() {
  const [script, setScript] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [rememberKey, setRememberKey] = useState(false);
  const [settings, setSettings] = useState({
    width: 1080,
    height: 1920,
    fps: 30,
    sceneSeconds: 7,
    style: "Dark premium technology documentary. Near-black backgrounds, crisp white typography, restrained cyan and amber accents, elegant technical diagrams, dimensional depth, precise motion."
  });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [expanded, setExpanded] = useState({});
  const [downloadUrl, setDownloadUrl] = useState("");

  const wordCount = useMemo(() => script.trim() ? script.trim().split(/\s+/).length : 0, [script]);

  useEffect(() => {
    const storedKey = localStorage.getItem("frameforge-gemini-key");
    if (storedKey) {
      setApiKey(storedKey);
      setRememberKey(true);
    }
  }, []);

  useEffect(() => {
    if (rememberKey && apiKey) localStorage.setItem("frameforge-gemini-key", apiKey);
    else localStorage.removeItem("frameforge-gemini-key");
  }, [apiKey, rememberKey]);

  async function generate() {
    setError("");
    setDownloadUrl("");
    setResult(null);
    setBusy("generate");
    setProgress("Queueing scene generation on Trigger.dev...");
    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script, apiKey, settings })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not queue scene generation.");

      let completed = false;
      while (!completed) {
        await new Promise(resolve => setTimeout(resolve, 3000));
        const statusResponse = await fetch(`/api/generate/${data.jobId}`, { cache: "no-store" });
        const status = await statusResponse.json();
        if (!statusResponse.ok) throw new Error(status.error || "Could not read generation status.");

        if (status.status === "completed") {
          completed = true;
          setResult(status.result);
          setExpanded(Object.fromEntries(status.result.scenes.map((scene, index) => [scene.id, index === 0])));
          setProgress(`Generated ${status.result.scenes.length} independent scene implementations.`);
        } else if (status.status === "failed") {
          throw new Error(status.error || "Scene generation failed.");
        } else {
          setProgress(`Trigger.dev: ${String(status.stage).replaceAll("_", " ")}...`);
        }
      }
    } catch (err) {
      setError(err.message);
      setProgress("");
    } finally {
      setBusy("");
    }
  }

  async function render() {
    setError("");
    setBusy("render");
    setProgress("Saving the job and starting the durable Trigger.dev workflow...");
    try {
      const response = await fetch("/api/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ script, videoTitle: result.videoTitle, scenes: result.scenes, settings: result.settings })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not queue video job.");
      setProgress(`Job ${data.jobId} queued. Kokoro is generating narration for each scene...`);
      let completed = false;
      while (!completed) {
        await new Promise(resolve => setTimeout(resolve, 5000));
        const statusResponse = await fetch(`/api/jobs/${data.jobId}`, { cache: "no-store" });
        const status = await statusResponse.json();
        if (!statusResponse.ok) throw new Error(status.error || "Could not read job status.");
        const completedScenes = status.progress?.completedScenes ?? status.progress?.completed;
        const totalScenes = status.progress?.totalScenes ?? status.progress?.total;
        const progressLabel = completedScenes != null && totalScenes != null ? ` (${completedScenes}/${totalScenes} scenes)` : "";
        setProgress(`Job ${data.jobId}: ${String(status.stage).replaceAll("_"," ")}${progressLabel}`);
        if (status.status === "completed") {
          completed = true;
          setDownloadUrl(status.result.finalUrl);
          setProgress("Modal finished rendering. Scene videos and the final MP4 are stored in Cloudflare R2.");
        } else if (status.status === "failed") {
          throw new Error(status.error || "Video generation failed.");
        }
      }
    } catch (err) {
      setError(err.message);
      setProgress("");
    } finally {
      setBusy("");
    }
  }

  function toggleScene(id) {
    setExpanded(prev => ({ ...prev, [id]: !prev[id] }));
  }

  function updateSetting(key, value) {
    setSettings(prev => ({ ...prev, [key]: value }));
  }

  return (
    <main className="mx-auto min-h-screen max-w-[1500px] px-5 py-7 md:px-8 md:py-10">
      <header className="mb-9 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-indigo-300/20 bg-indigo-400/10 text-indigo-200">
            <Aperture size={23} />
          </div>
          <div>
            <div className="text-lg font-bold tracking-tight">FrameForge <span className="text-indigo-300">AI</span></div>
            <div className="text-xs text-slate-500">Script-to-motion-graphics studio</div>
          </div>
        </div>
        <div className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-400">
          <span className="h-2 w-2 rounded-full bg-emerald-400" />
          Cloud rendering on Modal
        </div>
      </header>

      <section className="mb-8 max-w-3xl">
        <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-indigo-300/20 bg-indigo-400/10 px-3 py-1.5 text-xs font-medium text-indigo-200">
          <WandSparkles size={13} /> AI-directed · Code-generated · Frame-rendered
        </div>
        <h1 className="text-3xl font-semibold tracking-tight md:text-5xl md:leading-[1.12]">
          Turn a script into a <span className="text-indigo-300">moving visual story.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-400 md:text-base">
          Gemini plans the story and writes original scene code. Kokoro narrates every scene with one consistent voice; Whisper supplies word timings; HyperFrames and FFmpeg on Modal render and assemble the final video.
        </p>
      </section>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.12fr)_minmax(360px,.88fr)]">
        <section className="space-y-5">
          <div className="panel rounded-2xl p-5 md:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold"><KeyRound size={16} className="text-indigo-300" /> Gemini API key</div>
              <span className="text-[11px] text-slate-500">Required</span>
            </div>
            <div className="relative">
              <input
                className="field h-12 px-4 pr-12 mono text-sm"
                type={showKey ? "text" : "password"}
                placeholder="Paste your Gemini API key"
                value={apiKey}
                onChange={event => setApiKey(event.target.value)}
                autoComplete="off"
              />
              <button onClick={() => setShowKey(!showKey)} className="absolute right-3 top-3 text-slate-500 hover:text-white" aria-label="Toggle API key visibility">
                {showKey ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-xs text-slate-400">
              <input type="checkbox" checked={rememberKey} onChange={event => setRememberKey(event.target.checked)} className="accent-indigo-400" />
              Remember key in this browser
            </label>
            <p className="mt-2 text-[11px] leading-5 text-slate-500">The key is sent to your Next.js server and included in the Trigger.dev task payload so the worker can call Gemini. It is not embedded in scene files. If you choose to remember it, it is stored in this browser's local storage.</p>
          </div>

          <div className="panel rounded-2xl p-5 md:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold"><Clapperboard size={16} className="text-indigo-300" /> Your script</div>
              <span className="text-xs text-slate-500">{wordCount.toLocaleString()} words</span>
            </div>
            <textarea
              className="field min-h-[330px] resize-y p-4 text-sm leading-7"
              placeholder="Paste your complete narration script here..."
              value={script}
              onChange={event => setScript(event.target.value)}
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">Scene planning preserves the original narration excerpts.</span>
              <button onClick={() => setScript(DEFAULT_SCRIPT)} className="text-xs text-indigo-300 hover:text-indigo-200">Load sample script</button>
            </div>
          </div>

          <div className="panel rounded-2xl p-5 md:p-6">
            <div className="mb-4 flex items-center gap-2 text-sm font-semibold"><Settings2 size={16} className="text-indigo-300" /> Video settings</div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs text-slate-400">Format
                <select className="field mt-2 h-11 px-3" value={`${settings.width}x${settings.height}`} onChange={e => updateSetting("width", e.target.value.startsWith("1920") ? 1920 : 1080) || updateSetting("height", e.target.value.startsWith("1920") ? 1080 : 1920)}>
                  <option value="1080x1920">Portrait · 9:16</option>
                  <option value="1920x1080">Landscape · 16:9</option>
                </select>
              </label>
              <label className="text-xs text-slate-400">Frame rate
                <select className="field mt-2 h-11 px-3" value={settings.fps} onChange={e => updateSetting("fps", Number(e.target.value))}>
                  <option value="24">24 FPS</option><option value="30">30 FPS</option><option value="60">60 FPS</option>
                </select>
              </label>
              <label className="text-xs text-slate-400">Target scene duration
                <select className="field mt-2 h-11 px-3" value={settings.sceneSeconds} onChange={e => updateSetting("sceneSeconds", Number(e.target.value))}>
                  <option value="5">5 seconds</option><option value="7">7 seconds</option><option value="9">9 seconds</option><option value="11">11 seconds</option>
                </select>
              </label>
              <label className="text-xs text-slate-400">Rendering engine
                <div className="field mt-2 flex h-11 items-center gap-2 px-3 text-slate-300"><Film size={15} className="text-indigo-300" /> HyperFrames + FFmpeg</div>
              </label>
            </div>
            <label className="mt-4 block text-xs text-slate-400">Visual direction
              <textarea className="field mt-2 min-h-[92px] resize-y p-3 text-sm leading-6" value={settings.style} onChange={e => updateSetting("style", e.target.value)} />
            </label>
          </div>

          <button
            onClick={generate}
            disabled={busy !== "" || !script.trim() || !apiKey.trim()}
            className="btn-primary flex h-14 w-full items-center justify-center gap-2 rounded-xl text-sm"
          >
            {busy === "generate" ? <><LoaderCircle size={18} className="animate-spin" /> Generating scene plan and code...</> : <><WandSparkles size={18} /> Analyse script & generate every scene</>}
          </button>
        </section>

        <aside className="space-y-5">
          <div className="panel rounded-2xl p-5 md:p-6">
            <div className="mb-5 flex items-center justify-between">
              <div className="text-sm font-semibold">Production pipeline</div>
              <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-slate-500">Kokoro + Whisper audio</span>
            </div>
            <div className="space-y-4">
              <PipelineStep icon={<Layers3 size={17}/>} title="1. Script analysis" description="Gemini identifies narrative beats and creates the scene breakdown." active={busy === "generate"} done={!!result} />
              <PipelineStep icon={<Code2 size={17}/>} title="2. Scene code generation" description="Gemini writes original HTML, CSS, SVG and GSAP code for every scene." active={busy === "generate"} done={!!result} />
              <PipelineStep icon={<Film size={17}/>} title="3. Render individual scenes" description="Modal renders each scene and uploads its MP4 directly to Cloudflare R2." active={busy === "render"} done={!!downloadUrl} />
              <PipelineStep icon={<Clapperboard size={17}/>} title="4. Merge final video" description="Modal assembles the final MP4 and uploads it directly to Cloudflare R2." active={busy === "render" && progress.includes("assembling")} done={!!downloadUrl} />
            </div>
          </div>

          {(progress || error) && (
            <div className={`rounded-xl border p-4 text-sm ${error ? "border-red-400/20 bg-red-400/[0.06] text-red-200" : "border-indigo-300/20 bg-indigo-400/[0.06] text-indigo-100"}`}>
              <div className="flex items-start gap-2">
                {error ? <AlertCircle size={17} className="mt-0.5 shrink-0" /> : <LoaderCircle size={17} className={`mt-0.5 shrink-0 ${busy ? "animate-spin" : ""}`} />}
                <div>{error || progress}</div>
              </div>
            </div>
          )}

          {result && (
            <div className="panel rounded-2xl p-5 md:p-6">
              <div className="mb-4 flex items-center justify-between">
                <div className="text-sm font-semibold">Generated video plan</div>
                <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 text-[10px] text-emerald-300">{result.scenes.length} scenes</span>
              </div>
              <h2 className="text-xl font-semibold">{result.videoTitle}</h2>
              <p className="mt-2 text-xs leading-5 text-slate-400">{result.creativeDirection}</p>
              <div className="mt-5 space-y-2">
                {result.scenes.map((scene, index) => (
                  <div key={scene.id} className="overflow-hidden rounded-xl border border-white/[0.08] bg-black/20">
                    <button onClick={() => toggleScene(scene.id)} className="flex w-full items-center gap-3 p-3 text-left hover:bg-white/[0.025]">
                      <span className="mono text-[11px] text-indigo-300">{String(index + 1).padStart(2, "0")}</span>
                      <span className="min-w-0 flex-1 text-sm font-medium">{scene.title}</span>
                      <span className="flex items-center gap-1 text-[10px] text-slate-500"><Clock3 size={12}/>{scene.duration}s</span>
                      {expanded[scene.id] ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                    </button>
                    {expanded[scene.id] && (
                      <div className="space-y-3 border-t border-white/[0.07] p-3">
                        <div><div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Visual direction</div><p className="text-xs leading-5 text-slate-300">{scene.visualDescription}</p></div>
                        <div><div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Animation plan</div><p className="text-xs leading-5 text-slate-300">{scene.animationPlan}</p></div>
                        <div><div className="mb-1 text-[10px] uppercase tracking-wider text-slate-500">Narration excerpt</div><p className="text-xs leading-5 text-slate-400">{scene.narration}</p></div>
                        <details className="group">
                          <summary className="cursor-pointer text-xs text-indigo-300">Inspect generated scene code</summary>
                          <div className="mt-2 max-h-64 overflow-auto rounded-lg bg-black/40 p-3">
                            <div className="mb-2 text-[10px] text-slate-500">HTML</div><pre className="mono whitespace-pre-wrap break-words text-[10px] leading-5 text-slate-300">{scene.code.html}</pre>
                            <div className="mb-2 mt-4 text-[10px] text-slate-500">CSS</div><pre className="mono whitespace-pre-wrap break-words text-[10px] leading-5 text-slate-300">{scene.code.css}</pre>
                            <div className="mb-2 mt-4 text-[10px] text-slate-500">JAVASCRIPT</div><pre className="mono whitespace-pre-wrap break-words text-[10px] leading-5 text-slate-300">{scene.code.javascript}</pre>
                          </div>
                        </details>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <button onClick={render} disabled={busy !== ""} className="btn-primary mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm">
                {busy === "render" ? <><LoaderCircle size={17} className="animate-spin"/> Rendering scenes...</> : <><Play size={17}/> Render all scenes & merge</>}
              </button>

              {downloadUrl && (
                <a href={downloadUrl} className="mt-3 flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-emerald-300/20 bg-emerald-400/10 text-sm font-semibold text-emerald-200 hover:bg-emerald-400/15">
                  <Download size={17}/> Download final MP4
                </a>
              )}
              <p className="mt-3 text-center text-[10px] leading-5 text-slate-500">Rendering runs on Modal cloud workers. Scene videos and the final MP4 are stored in Cloudflare R2.</p>
            </div>
          )}

          {!result && (
            <div className="panel flex min-h-[250px] flex-col items-center justify-center rounded-2xl p-8 text-center">
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-300/15 bg-indigo-400/[0.07] text-indigo-300"><Film size={25}/></div>
              <div className="text-sm font-semibold text-slate-200">Your scenes will appear here</div>
              <p className="mt-2 max-w-xs text-xs leading-5 text-slate-500">Paste a script, add your Gemini API key, and generate a complete scene-by-scene visual treatment.</p>
            </div>
          )}

          <div className="rounded-xl border border-amber-300/15 bg-amber-300/[0.045] p-4">
            <div className="text-xs font-semibold text-amber-200">Local execution notice</div>
            <p className="mt-1.5 text-[11px] leading-5 text-slate-400">Gemini-generated JavaScript is executed by the local HyperFrames renderer. Only render scripts you generated and trust. Do not expose this development server to the public internet.</p>
          </div>
        </aside>
      </div>

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] pt-5 text-[11px] text-slate-600">
        <span>FrameForge AI · Code-first video generation</span>
        <span>Next.js 16 · Gemini · HyperFrames · FFmpeg</span>
      </footer>
    </main>
  );
}

function PipelineStep({ icon, title, description, active, done }) {
  return (
    <div className="flex gap-3">
      <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${done ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-300" : active ? "border-indigo-300/30 bg-indigo-300/10 text-indigo-200" : "border-white/10 bg-white/[0.03] text-slate-500"}`}>
        {done ? <CheckCircle2 size={17}/> : icon}
      </div>
      <div className="pt-0.5">
        <div className="text-xs font-semibold text-slate-200">{title}</div>
        <div className="mt-1 text-[11px] leading-5 text-slate-500">{description}</div>
      </div>
    </div>
  );
}