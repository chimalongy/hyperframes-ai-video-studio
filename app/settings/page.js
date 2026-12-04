"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Aperture, CheckCircle2, Cpu, LoaderCircle, Pencil, Plus,
  Settings2, ShieldAlert, Star, Trash2, X
} from "lucide-react";

const EMPTY_FORM = {
  name: "",
  apiUrl: "",
  modelId: "",
  makeDefault: false
};

export default function SettingsPage() {
  const [models, setModels] = useState([]);
  const [defaultModelId, setDefaultModelId] = useState("");
  const [hasTokenId, setHasTokenId] = useState(false);
  const [hasTokenSecret, setHasTokenSecret] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingModel, setEditingModel] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function applySettings(data) {
    setModels(Array.isArray(data.models) ? data.models : []);
    setDefaultModelId(data.defaultModelId || "");
    setHasTokenId(Boolean(data.hasTokenId));
    setHasTokenSecret(Boolean(data.hasTokenSecret));
    setConfigured(Boolean(data.configured));
  }

  useEffect(() => {
    async function loadSettings() {
      try {
        const response = await fetch("/api/settings", { cache: "no-store" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Could not load settings.");
        applySettings(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    }
    loadSettings();
  }, []);

  function openAddModal() {
    setEditingModel(null);
    setForm(EMPTY_FORM);
    setFormError("");
    setModalOpen(true);
  }

  function openEditModal(model) {
    setEditingModel(model);
    setForm({
      name: model.name || "",
      apiUrl: model.apiUrl || "",
      modelId: model.modelId || "",
      makeDefault: model.id === defaultModelId
    });
    setFormError("");
    setModalOpen(true);
  }

  function closeModal() {
    if (submitting) return;
    setModalOpen(false);
    setEditingModel(null);
    setFormError("");
  }

  async function submitModelForm(event) {
    event.preventDefault();
    setSubmitting(true);
    setFormError("");
    setError("");
    setNotice("");
    try {
      const isEdit = Boolean(editingModel);
      const url = isEdit
        ? `/api/settings/models/${encodeURIComponent(editingModel.id)}`
        : "/api/settings/models";
      const response = await fetch(url, {
        method: isEdit ? "PUT" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(
          isEdit
            ? { name: form.name, apiUrl: form.apiUrl, modelId: form.modelId }
            : { name: form.name, apiUrl: form.apiUrl, modelId: form.modelId, makeDefault: form.makeDefault }
        )
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not save model.");
      applySettings(data.settings);
      setModalOpen(false);
      setEditingModel(null);
      setNotice(isEdit ? `Updated "${data.model.name}".` : `Added "${data.model.name}".`);
    } catch (err) {
      setFormError(err.message || "Could not save model.");
    } finally {
      setSubmitting(false);
    }
  }

  async function selectDefault(model) {
    setBusyId(`default:${model.id}`);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ defaultModelId: model.id })
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not update default model.");
      applySettings(data);
      setNotice(`Default system model set to "${model.name}" (${model.modelId}).`);
    } catch (err) {
      setError(err.message || "Could not update default model.");
    } finally {
      setBusyId("");
    }
  }

  async function deleteModel(model) {
    const confirmed = window.confirm(
      `Delete "${model.name}" (${model.modelId})?${model.id === defaultModelId ? " Another configured model will become the default." : ""}`
    );
    if (!confirmed) return;

    setBusyId(`delete:${model.id}`);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/settings/models/${encodeURIComponent(model.id)}`, {
        method: "DELETE"
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not delete model.");
      applySettings(data.settings);
      setNotice(`Deleted "${model.name}".`);
    } catch (err) {
      setError(err.message || "Could not delete model.");
    } finally {
      setBusyId("");
    }
  }

  const activeModel = models.find(item => item.id === defaultModelId) || models[0] || null;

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

      <section className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[.18em] text-indigo-300">
            <Settings2 size={14} /> Provider &amp; model configuration
          </div>
          <h1 className="text-3xl font-semibold tracking-tight md:text-4xl">Settings</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
            Add and manage Modal LLM endpoints, choose the default model used for scene planning and code generation, and verify proxy credentials from your environment.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="btn-primary inline-flex h-11 items-center gap-2 rounded-xl px-4 text-xs"
        >
          <Plus size={15} /> Add model
        </button>
      </section>

      {notice && <div className="mb-4 flex items-center gap-2 rounded-xl border border-emerald-300/20 bg-emerald-400/[.07] p-3 text-sm text-emerald-200"><CheckCircle2 size={16} />{notice}</div>}
      {error && <div className="mb-4 rounded-xl border border-red-300/20 bg-red-400/[.07] p-3 text-sm text-red-200">{error}</div>}

      <div className="space-y-6">
        <section className="panel rounded-2xl p-5 md:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-200">
                {configured
                  ? <CheckCircle2 size={16} className="text-emerald-400" />
                  : <ShieldAlert size={16} className="text-amber-300" />}
                Modal proxy authentication: {configured ? "Ready" : "Incomplete"}
              </div>
              <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-400">
                <span><span className="mono text-slate-300">MODAL_PROXY_TOKEN_ID</span>: {hasTokenId ? "Present in .env" : "Missing"}</span>
                <span><span className="mono text-slate-300">MODAL_PROXY_TOKEN_SECRET</span>: {hasTokenSecret ? "Present in .env" : "Missing"}</span>
              </div>
              <p className="mt-2 text-[11px] text-slate-500">
                Proxy credentials are read strictly from server environment variables and are never sent to the browser.
              </p>
            </div>
            {activeModel && (
              <div className="rounded-xl border border-indigo-300/20 bg-indigo-400/10 px-3.5 py-2.5 text-right">
                <div className="text-[10px] uppercase tracking-wider text-indigo-300">Active default</div>
                <div className="mt-0.5 text-sm font-semibold text-slate-100">{activeModel.name}</div>
                <div className="mono text-[11px] text-indigo-200/80">{activeModel.modelId}</div>
              </div>
            )}
          </div>
        </section>

        <section className="panel rounded-2xl p-5 md:p-7">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Configured LLM models</h2>
              <p className="mt-1 text-xs text-slate-500">
                {models.length} {models.length === 1 ? "model" : "models"} saved · switching the default takes effect on the next workflow run
              </p>
            </div>
            {loading && <LoaderCircle size={17} className="animate-spin text-indigo-300" />}
          </div>

          {loading ? (
            <div className="flex items-center gap-2 py-8 text-sm text-slate-400">
              <LoaderCircle size={16} className="animate-spin" /> Loading models...
            </div>
          ) : models.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-8 text-center">
              <p className="text-sm text-slate-400">No LLM models configured yet.</p>
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-2 rounded-lg border border-indigo-300/25 bg-indigo-400/10 px-4 py-2 text-xs font-semibold text-indigo-200 hover:bg-indigo-400/15"
              >
                <Plus size={14} /> Add your first model
              </button>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {models.map(model => {
                const isDefault = model.id === defaultModelId;
                const settingDefault = busyId === `default:${model.id}`;
                const deleting = busyId === `delete:${model.id}`;
                const disableActions = Boolean(busyId);
                return (
                  <article
                    key={model.id}
                    className={`rounded-xl border p-4 transition ${
                      isDefault
                        ? "border-indigo-300/35 bg-indigo-400/[.07]"
                        : "border-white/[.08] bg-black/20 hover:border-white/15"
                    }`}
                  >
                    <div className="mb-3 flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                          isDefault
                            ? "border-indigo-300/30 bg-indigo-400/15 text-indigo-200"
                            : "border-white/10 bg-white/[.04] text-slate-300"
                        }`}>
                          <Cpu size={16} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="truncate text-sm font-semibold text-slate-100">{model.name}</h3>
                            {isDefault && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-200">
                                <Star size={10} className="fill-current" /> Default
                              </span>
                            )}
                          </div>
                          <div className="mono mt-0.5 truncate text-[11px] text-indigo-200/90">{model.modelId}</div>
                        </div>
                      </div>
                    </div>

                    <div className="mb-4 rounded-lg border border-white/[.06] bg-black/25 px-3 py-2">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">Endpoint URL</div>
                      <div className="mono mt-0.5 break-all text-[11px] text-slate-300">{model.apiUrl}</div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={isDefault || disableActions}
                        onClick={() => selectDefault(model)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                          isDefault
                            ? "cursor-default border-emerald-300/20 bg-emerald-400/10 text-emerald-200"
                            : "border-indigo-300/25 bg-indigo-400/10 text-indigo-200 hover:bg-indigo-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                        }`}
                      >
                        {settingDefault ? <LoaderCircle size={13} className="animate-spin" /> : <Star size={13} className={isDefault ? "fill-current" : ""} />}
                        {isDefault ? "Selected default" : settingDefault ? "Setting..." : "Set as default"}
                      </button>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={disableActions}
                          onClick={() => openEditModal(model)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-slate-300 hover:border-indigo-300/30 hover:bg-white/[.04] disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          <Pencil size={12} /> Edit
                        </button>
                        <button
                          type="button"
                          disabled={models.length <= 1 || disableActions}
                          onClick={() => deleteModel(model)}
                          title={models.length <= 1 ? "At least one model must remain configured" : `Delete ${model.name}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-300/15 px-3 py-1.5 text-xs text-red-200/80 hover:border-red-300/35 hover:bg-red-400/[.08] hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {deleting ? <LoaderCircle size={12} className="animate-spin" /> : <Trash2 size={12} />}
                          {deleting ? "Deleting..." : "Delete"}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/75 p-4 backdrop-blur-sm"
          onMouseDown={event => { if (event.target === event.currentTarget) closeModal(); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="model-modal-title"
            className="panel my-auto w-full max-w-lg rounded-2xl p-5 md:p-6"
          >
            <div className="mb-5 flex items-start justify-between gap-4">
              <div>
                <h2 id="model-modal-title" className="text-lg font-semibold">
                  {editingModel ? "Edit LLM model" : "Add LLM model"}
                </h2>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Configure a Modal Model API endpoint. Requests authenticate with your `.env` proxy token credentials.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                disabled={submitting}
                aria-label="Close"
                className="rounded-lg p-2 text-slate-400 hover:bg-white/[.06] hover:text-white disabled:opacity-40"
              >
                <X size={17} />
              </button>
            </div>

            <form onSubmit={submitModelForm} className="space-y-4">
              <label className="block text-xs text-slate-400">
                Name
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={form.name}
                  onChange={event => setForm(current => ({ ...current, name: event.target.value }))}
                  placeholder="e.g. GLM 5.4"
                  className="field mt-2 h-11 px-3 text-sm"
                />
              </label>

              <label className="block text-xs text-slate-400">
                Endpoint URL
                <input
                  type="url"
                  required
                  maxLength={500}
                  value={form.apiUrl}
                  onChange={event => setForm(current => ({ ...current, apiUrl: event.target.value }))}
                  placeholder="https://abisola-mercy-odeshola--ep-glm-5-4-server.us-west.modal.direct"
                  className="field mono mt-2 h-11 px-3 text-xs"
                />
              </label>

              <label className="block text-xs text-slate-400">
                LLM Model ID
                <input
                  type="text"
                  required
                  maxLength={200}
                  value={form.modelId}
                  onChange={event => setForm(current => ({ ...current, modelId: event.target.value }))}
                  placeholder="e.g. zai-org/GLM-5.4"
                  className="field mono mt-2 h-11 px-3 text-xs"
                />
              </label>

              {!editingModel && (
                <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs text-slate-300">
                  <input
                    type="checkbox"
                    checked={form.makeDefault}
                    onChange={event => setForm(current => ({ ...current, makeDefault: event.target.checked }))}
                    className="h-4 w-4 rounded border-white/20 bg-black/40 accent-indigo-400"
                  />
                  Set as the default system model immediately
                </label>
              )}

              {formError && (
                <p role="alert" className="rounded-lg border border-red-300/15 bg-red-400/[.05] p-3 text-xs leading-5 text-red-200">
                  {formError}
                </p>
              )}

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={submitting}
                  className="rounded-lg border border-white/10 px-4 py-2.5 text-xs text-slate-300 hover:bg-white/[.04] disabled:opacity-40"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting || !form.name.trim() || !form.apiUrl.trim() || !form.modelId.trim()}
                  className="btn-primary inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-xs disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {submitting && <LoaderCircle size={14} className="animate-spin" />}
                  {submitting ? "Saving..." : editingModel ? "Save changes" : "Add model"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}
