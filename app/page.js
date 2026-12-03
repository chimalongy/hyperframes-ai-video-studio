"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Aperture, ArrowRight, Clapperboard, Clock3, Film, LoaderCircle,
  Plus, Settings2, Trash2, WandSparkles, X
} from "lucide-react";
import { DEFAULT_VIDEO_SETTINGS } from "@/lib/video-settings";

function formatTime(value) {
  if (!value) return "Just created";
  try { return new Date(value).toLocaleString(); } catch { return String(value); }
}

function postStatus(post) {
  return post.video_status || post.scene_status || "created";
}

function statusStyle(status) {
  if (status === "completed") return "border-emerald-300/20 bg-emerald-400/10 text-emerald-200";
  if (status === "failed") return "border-red-300/20 bg-red-400/10 text-red-200";
  if (status === "running" || status === "queued" || status === "cancel_requested") return "border-indigo-300/20 bg-indigo-400/10 text-indigo-200";
  return "border-white/10 bg-white/[.04] text-slate-400";
}

export default function Home() {
  const router = useRouter();
  const [posts, setPosts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [creating, setCreating] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState("");
  const [script, setScript] = useState("");
  const [settings, setSettings] = useState(DEFAULT_VIDEO_SETTINGS);
  const [createError, setCreateError] = useState("");
  const [deletingPostId, setDeletingPostId] = useState("");
  const [actionError, setActionError] = useState("");

  const wordCount = useMemo(
    () => script.trim() ? script.trim().split(/\s+/).length : 0,
    [script]
  );

  const refreshPosts = useCallback(async () => {
    try {
      const response = await fetch("/api/posts", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not load Posts.");
      setPosts(data.posts || []);
      setLoadError("");
    } catch (error) {
      setLoadError(error.message || "Could not load Posts.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshPosts();
    const timer = setInterval(refreshPosts, 15000);
    return () => clearInterval(timer);
  }, [refreshPosts]);

  async function createPost(event) {
    event.preventDefault();
    setCreating(true);
    setCreateError("");
    try {
      const response = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title, script, settings })
      });
      const data = await response.json();
      if (!response.ok) {
        if (data.postId) {
          setShowForm(false);
          await refreshPosts();
          router.push(`/pipeline?postId=${encodeURIComponent(data.postId)}`);
          return;
        }
        throw new Error(data.error || "Could not create Post.");
      }
      router.push(`/pipeline?postId=${encodeURIComponent(data.postId)}`);
    } catch (error) {
      setCreateError(error.message || "Could not create Post.");
    } finally {
      setCreating(false);
    }
  }

  async function deletePost(post) {
    const confirmed = window.confirm(
      `Permanently delete "${post.title}" and all of its workflow history and generated media from R2? This cannot be undone.`
    );
    if (!confirmed) return;

    setDeletingPostId(post.id);
    setActionError("");
    try {
      const response = await fetch(`/api/posts/${encodeURIComponent(post.id)}`, { method: "DELETE" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete Post.");
      setPosts(current => current.filter(item => item.id !== post.id));
      await refreshPosts();
    } catch (error) {
      setActionError(error.message || "Could not delete Post and its media.");
    } finally {
      setDeletingPostId("");
    }
  }

  function updateSetting(key, value) {
    setSettings(current => ({ ...current, [key]: value }));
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
          Cloud orchestration · Modal rendering
        </div>
        <nav className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-1 text-xs">
          <Link href="/" className="rounded-lg bg-indigo-400/15 px-4 py-2 font-semibold text-indigo-200">Studio</Link>
          <Link href="/pipeline" className="rounded-lg px-4 py-2 text-slate-400 hover:bg-white/[0.06]">Execution pipeline</Link>
          <Link href="/settings" className="rounded-lg px-4 py-2 text-slate-400 hover:bg-white/[0.06]">Settings</Link>
        </nav>
      </header>

      <section className="mb-8 flex flex-wrap items-end justify-between gap-5">
        <div className="max-w-3xl">
          <div className="mb-3 inline-flex items-center gap-2 rounded-full border border-indigo-300/20 bg-indigo-400/10 px-3 py-1.5 text-xs font-medium text-indigo-200">
            <WandSparkles size={13} /> AI-directed · Code-generated · Frame-rendered
          </div>
          <h1 className="text-3xl font-semibold tracking-tight md:text-5xl md:leading-[1.12]">
            Every video starts with a <span className="text-indigo-300">Post.</span>
          </h1>
          <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-400 md:text-base">
            Each Post keeps its title, script, scene plan, narration, timed scene code, renders, and final video together from start to finish.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setCreateError(""); setShowForm(true); }}
          className="btn-primary flex h-12 items-center justify-center gap-2 rounded-xl px-5 text-sm"
        >
          <Plus size={17} /> Create new Post
        </button>
      </section>

      {loadError && (
        <div role="alert" className="mb-5 rounded-xl border border-red-300/20 bg-red-400/[.06] p-4 text-sm text-red-200">
          {loadError}
        </div>
      )}
      {actionError && (
        <div role="alert" className="mb-5 rounded-xl border border-red-300/20 bg-red-400/[.06] p-4 text-sm text-red-200">
          {actionError}
        </div>
      )}

      <section className="panel rounded-2xl p-5 md:p-7">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Your Posts</h2>
            <p className="mt-1 text-xs text-slate-500">{posts.length} {posts.length === 1 ? "Post" : "Posts"} · each has its own complete production history</p>
          </div>
          {loading && <LoaderCircle size={17} className="animate-spin text-indigo-300" />}
        </div>

        {loading && posts.length === 0 ? (
          <div className="py-16 text-center text-sm text-slate-500">Loading Posts...</div>
        ) : posts.length === 0 ? (
          <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-white/10 px-5 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-indigo-300/15 bg-indigo-400/[.07] text-indigo-300"><Clapperboard size={24} /></div>
            <h3 className="text-sm font-semibold text-slate-200">No Posts yet</h3>
            <p className="mt-2 max-w-sm text-xs leading-5 text-slate-500">Create a Post, add its title and script, and scene planning will start automatically.</p>
            <button type="button" onClick={() => setShowForm(true)} className="mt-5 inline-flex items-center gap-2 rounded-lg border border-indigo-300/20 bg-indigo-400/10 px-4 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-400/15">
              <Plus size={14} /> Create your first Post
            </button>
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {posts.map(post => {
              const status = postStatus(post);
              const stage = post.video_stage || post.scene_stage || "awaiting script";
              const postHref = `/pipeline?postId=${encodeURIComponent(post.id)}`;
              return (
                <article key={post.id} className="group rounded-xl border border-white/[.08] bg-black/20 p-4 transition hover:border-indigo-300/25 hover:bg-indigo-400/[.035]">
                  <div className="mb-3 flex items-start justify-between gap-2">
                    <Link href={postHref} className="flex min-w-0 flex-1 items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-indigo-300/15 bg-indigo-400/[.07] text-indigo-200">
                        <Film size={18} />
                      </div>
                      <h3 className="truncate text-sm font-semibold text-slate-100">{post.title}</h3>
                    </div>
                    <span className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] capitalize ${statusStyle(status)}`}>
                      {status.replaceAll("_", " ")}
                    </span>
                    </Link>
                    <button
                      type="button"
                      onClick={() => deletePost(post)}
                      disabled={!!deletingPostId}
                      aria-label={`Delete ${post.title}`}
                      title="Delete Post and generated media"
                      className="rounded-lg border border-red-300/15 p-2 text-red-300/70 hover:border-red-300/35 hover:bg-red-400/[.08] hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {deletingPostId === post.id
                        ? <LoaderCircle size={15} className="animate-spin" />
                        : <Trash2 size={15} />}
                    </button>
                  </div>
                  <Link href={postHref} className="block">
                    <p className="line-clamp-2 min-h-10 text-xs leading-5 text-slate-400">
                      {post.script_characters ? `${post.script_characters.toLocaleString()} characters in script` : "Script not added"}
                      {post.scene_error || post.video_error ? ` · ${post.scene_error || post.video_error}` : ""}
                    </p>
                    <div className="mt-4 flex items-center justify-between border-t border-white/[.06] pt-3 text-[10px] text-slate-500">
                      <span className="flex items-center gap-1.5"><Clock3 size={12} />{formatTime(post.updated_at)}</span>
                      <span className="flex items-center gap-1.5 capitalize">{stage.replaceAll("_", " ")}<ArrowRight size={13} className="transition group-hover:translate-x-0.5" /></span>
                    </div>
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-white/[.07] pt-5 text-[11px] text-slate-600">
        <span>FrameForge AI · Post-based video production</span>
        <span>Next.js · Kimi · HyperFrames · FFmpeg</span>
      </footer>

      {showForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm">
          <section role="dialog" aria-modal="true" aria-labelledby="create-post-title" className="panel my-auto max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl p-5 md:p-7">
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="create-post-title" className="text-lg font-semibold">Create a Post</h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">Add a title and script. Scene planning will begin as soon as the Post is created.</p>
              </div>
              <button type="button" onClick={() => setShowForm(false)} aria-label="Close" className="rounded-lg p-2 text-slate-400 hover:bg-white/[.06] hover:text-white">
                <X size={17} />
              </button>
            </div>
            <form onSubmit={createPost} className="space-y-4">
              <label className="block text-xs text-slate-400">Post title
                <input
                  required
                  maxLength={160}
                  value={title}
                  onChange={event => setTitle(event.target.value)}
                  placeholder="Give this video a title"
                  className="field mt-2 h-11 px-3 text-sm"
                />
              </label>
              <label className="block text-xs text-slate-400">Script <span className="text-slate-600">{wordCount.toLocaleString()} words</span>
                <textarea
                  required
                  minLength={80}
                  value={script}
                  onChange={event => setScript(event.target.value)}
                  placeholder="Paste the complete narration script for this Post..."
                  className="field mt-2 min-h-[220px] resize-y p-3 text-sm leading-6"
                />
              </label>

              <details className="rounded-xl border border-white/[.07] bg-black/15 p-4">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-slate-300">
                  <Settings2 size={14} className="text-indigo-300" /> Video settings
                </summary>
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="text-xs text-slate-400">Format
                    <select
                      className="field mt-2 h-10 px-3"
                      value={`${settings.width}x${settings.height}`}
                      onChange={event => {
                        const landscape = event.target.value === "1920x1080";
                        setSettings(current => ({ ...current, width: landscape ? 1920 : 1080, height: landscape ? 1080 : 1920 }));
                      }}
                    >
                      <option value="1080x1920">Portrait · 9:16</option>
                      <option value="1920x1080">Landscape · 16:9</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">Frame rate
                    <select className="field mt-2 h-10 px-3" value={settings.fps} onChange={event => updateSetting("fps", Number(event.target.value))}>
                      <option value="24">24 FPS</option><option value="30">30 FPS</option><option value="60">60 FPS</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">Target scene duration
                    <select className="field mt-2 h-10 px-3" value={settings.sceneSeconds} onChange={event => updateSetting("sceneSeconds", Number(event.target.value))}>
                      <option value="5">5 seconds</option><option value="7">7 seconds</option><option value="9">9 seconds</option><option value="11">11 seconds</option>
                    </select>
                  </label>
                  <label className="text-xs text-slate-400">Visual direction
                    <textarea className="field mt-2 min-h-10 p-2 text-xs leading-5" rows={3} value={settings.style} onChange={event => updateSetting("style", event.target.value)} />
                  </label>
                </div>
              </details>

              {createError && <p role="alert" className="rounded-lg border border-red-300/15 bg-red-400/[.05] p-3 text-xs leading-5 text-red-200">{createError}</p>}

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button type="button" onClick={() => setShowForm(false)} disabled={creating} className="rounded-lg border border-white/10 px-4 py-2.5 text-xs text-slate-300 hover:bg-white/[.04] disabled:opacity-40">Cancel</button>
                <button type="submit" disabled={creating || !title.trim() || script.trim().length < 80} className="btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40">
                  {creating ? <LoaderCircle size={14} className="animate-spin" /> : <WandSparkles size={14} />}
                  {creating ? "Creating Post & planning..." : "Create Post & plan scenes"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
