"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Aperture, CheckCircle2, KeyRound, LoaderCircle, Save, Settings2, ShieldAlert } from "lucide-react";

export default function SettingsPage() {
  const [model, setModel] = useState("moonshotai/Kimi-K3.1-Pro");
  const [apiUrl, setApiUrl] = useState("");
  const [hasTokenId, setHasTokenId] = useState(false);
  const [hasTokenSecret, setHasTokenSecret] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    async function loadSettings() {
      try {
        const response = await fetch("/api/settings", { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load settings.");
        setModel(data.model || "moonshotai/Kimi-K3.1-Pro");
        setApiUrl(data.apiUrl || "");
        setHasTokenId(Boolean(data.hasTokenId));
        setHasTokenSecret(Boolean(data.hasTokenSecret));
        setConfigured(Boolean(data.configured));
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadSettings();
  }, []);

  async function submitSettings(event) {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save settings.");
      setModel(data.model);
      setApiUrl(data.apiUrl || "");
      setHasTokenId(Boolean(data.hasTokenId));
      setHasTokenSecret(Boolean(data.hasTokenSecret));
      setConfigured(Boolean(data.configured));
      setNotice("Model setting saved to Neon.");
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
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
            <div className="text-xs text-slate-500">Application settings</div>
          </div>
        </div>
        <nav className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] p-1 text-xs">
          <Link href="/" className="rounded-lg px-4 py-2 text-slate-400 hover:bg-white/[.06]">Studio</Link>
          <Link href="/pipeline" className="rounded-lg px-4 py-2 text-slate-400 hover:bg-white/[.06]">Execution pipeline</Link>
          <Link href="/settings" className="rounded-lg bg-indigo-400/15 px-4 py-2 font-semibold text-indigo-200">Settings</Link>
        </nav>
      </header>

      <section className="mb-7">
        <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-indigo-300">
          <Settings2 size={14} /> Provider configuration
        </div>
        <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Settings</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          LLM requests use your Modal-hosted Kimi endpoint configured in environment variables (`LLM_API_URL`, `MODAL_PROXY_TOKEN_ID`, and `MODAL_PROXY_TOKEN_SECRET`).
        </p>
      </section>

      {notice && <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-300/20 bg-emerald-400/[.07] p-3 text-sm text-emerald-200"><CheckCircle2 size={16} />{notice}</div>}
      {error && <div className="mb-4 rounded-xl border border-red-300/20 bg-red-400/[.07] p-3 text-sm text-red-200">{error}</div>}

      <section className="panel max-w-2xl rounded-2xl p-5 md:p-7">
        {loading ? (
          <div className="flex items-center gap-2 p-2 text-sm text-slate-400"><LoaderCircle size={16} className="animate-spin" /> Loading settings...</div>
        ) : (
          <form onSubmit={submitSettings} className="space-y-5">
            <div className="rounded-xl border border-white/[.08] bg-black/25 p-4 text-xs">
              <div className="mb-2 flex items-center gap-2 font-semibold text-slate-200">
                {configured
                  ? <CheckCircle2 size={15} className="text-emerald-400" />
                  : <ShieldAlert size={15} className="text-amber-300" />}
                Modal LLM environment credentials: {configured ? "Configured" : "Incomplete"}
              </div>
              <div className="space-y-1 text-[11px] leading-5 text-slate-400">
                <div>Endpoint (`LLM_API_URL`): <span className="mono text-slate-200">{apiUrl || "Not configured"}</span></div>
                <div>Proxy token ID (`MODAL_PROXY_TOKEN_ID`): <span className="text-slate-200">{hasTokenId ? "Present in env" : "Missing"}</span></div>
                <div>Proxy token secret (`MODAL_PROXY_TOKEN_SECRET`): <span className="text-slate-200">{hasTokenSecret ? "Present in env" : "Missing"}</span></div>
              </div>
              <p className="mt-2 text-[11px] leading-5 text-slate-500">
                Modal key and secret values are read exclusively from server environment variables and are never sent to the browser.
              </p>
            </div>

            <label className="block text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <KeyRound size={13} className="text-indigo-300" /> LLM model ID
              </span>
              <input
                type="text"
                maxLength={200}
                className="field mt-2 h-11 px-3 text-sm text-slate-100"
                placeholder="moonshotai/Kimi-K3.1-Pro"
                value={model}
                onChange={event => setModel(event.target.value)}
                required
              />
            </label>

            <div className="flex flex-wrap gap-3">
              <button type="submit" disabled={saving} className="btn-primary flex h-11 items-center justify-center gap-2 rounded-xl px-5 text-sm disabled:opacity-50">
                {saving ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
                Save model
              </button>
            </div>
          </form>
        )}
      </section>
    </main>
  );
}
