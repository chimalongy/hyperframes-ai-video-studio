# FrameForge AI — Cloudflare Workflows + Modal

FrameForge runs its orchestration on Cloudflare Workflows, uses Modal-hosted `moonshotai/Kimi-K3.1-Pro` for scene planning and timed code generation, Kokoro for narration, Whisper for transcription, Modal for HyperFrames/FFmpeg rendering, Neon for job state, and Cloudflare R2 for media storage. Trigger.dev is not used.

## Credential model requested for this project

Service credentials and URLs (including `MODAL_PROXY_TOKEN_ID` and `MODAL_PROXY_TOKEN_SECRET`, plus fallback `LLM_API_URL` and `LLM_MODEL`) are configured in the Next.js application's environment. Configured LLM endpoints (such as `moonshotai/Kimi-K3.1-Pro` and `zai-org/GLM-5.4`) and the active default model selection are stored in Neon (`llm_models` and `app_settings`) and managed from `/settings`. When generation starts, the Next.js server sends the selected default model's endpoint/ID and environment credentials in the Cloudflare Workflow request payload because scene generation runs in that Workflow. The Workflow passes the required database and R2 values to Modal as request parameters.

- No Cloudflare Worker secrets are required.
- No Cloudflare custom bearer token is used.
- No Modal Secrets are required.
- No Modal custom API token is used.
- Cloudflare's normal account authentication is still required to deploy the Worker and bind its Workflow.

**Security trade-off:** the Worker start/status/callback endpoints, Modal render/status/cancel endpoints, and application Settings page/API are public and have no custom authentication. Anyone who can reach the application can change the saved LLM model; anyone who discovers the Worker or Modal URLs may submit or cancel jobs, send fake callbacks, or consume resources. The Modal proxy token credentials are never returned by the Settings API, though they are sent from Next.js to the Workflow over HTTPS when a generation starts. Do not publish service URLs or expose credentials to browser JavaScript. Add authentication before making this application publicly accessible.

## Environment variables

Create `.env.local` (or `.env`) and fill in the service values. Do not create `cloudflare/.dev.vars`, Worker secrets, or Modal Secrets.

```env
DATABASE_URL=postgresql://...
CLOUDFLARE_WORKFLOWS_URL=https://YOUR-WORKER.workers.dev
LLM_API_URL=https://abisola-mercy-odeshola--ep-kimi-k3-1-pro-server.us-west.modal.direct
LLM_MODEL=moonshotai/Kimi-K3.1-Pro
MODAL_PROXY_TOKEN_ID=...
MODAL_PROXY_TOKEN_SECRET=...
KOKORO_API_URL=https://...
KOKORO_VOICE=af_heart
KOKORO_SPEED=1
WHISPER_API_URL=https://...modal.run # Modal endpoint root; do not add /transcribe
WHISPER_LANGUAGE=en
R2_ACCOUNT_ID=...
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET=hyperframes-ai-video-studio
R2_PUBLIC_URL=https://...
MODAL_RENDER_API_URL=https://...modal.run
```

When hosted, these variables must be added to the Next.js application's hosting environment as well. They are not configured in Cloudflare or Modal dashboards.

## Database setup

Run `db/schema.sql` against the Neon database before starting the application, including when upgrading an existing deployment. It creates the `posts` table, associates scene and video jobs with their Post, and backfills existing job chains (including standalone jobs) into Posts. Post deletion cascades to its jobs and assets. The migration is safe to rerun. The schema also extends the job/asset tables for Workflow IDs and pipeline progress and creates the `app_settings` table used by the Settings page; it does not introduce a separate queue database.

## Deploy Cloudflare Workflows

Cloudflare requires the normal developer account login to deploy and create the Workflow binding. This is deployment authentication, not a runtime application secret. No Worker environment variables or secrets are needed.

```bash
cd cloudflare
npx wrangler login
cd ..
npm install
npm run cloudflare:deploy
```

Copy the deployed Worker URL into `CLOUDFLARE_WORKFLOWS_URL` in the Next.js application environment. The Worker requires only its `FRAMEFORGE_WORKFLOW` binding from `wrangler.toml`; all application configuration arrives in the request payload.

Deploying the Next.js application does not update the Cloudflare Worker. After changing `cloudflare/worker.js` or switching providers, run `npm run cloudflare:deploy` separately and confirm `CLOUDFLARE_WORKFLOWS_URL` points to that deployed Worker. Existing failed Workflow instances keep their old error; retry the job or submit a new one after deployment.

## Deploy Modal renderer

Install and log in to the Modal CLI for deployment, then deploy the renderer. No `modal secret create` command is used.

```bash
pip install modal
modal setup
modal deploy modal/renderer.py
```

Copy the deployed renderer base URL into `MODAL_RENDER_API_URL` in the Next.js application environment.

## Run the application

```bash
npm install
npm run dev
```

The Studio lists saved Posts and creates new ones with a title and script. Creating a Post stores both in Neon and starts scene planning. Opening a Post scopes the Execution pipeline to its complete history; the pipeline displays each stage, per-scene work, status and errors, and allows individual stages to be retriggered. Deleting a Post stops its active workflows, removes its generated objects from R2, then deletes the Post and its database history.

In the Execution pipeline's **Prepared scene plan** step, **Copy system prompt** copies the complete LLM JSON request (prompt, schema, model, and generation parameters; no credentials). **Paste scene plans** accepts the plan JSON; saving it clears stale media and restarts production from narration with the revised scenes.

## Runtime flow

1. Next.js creates a Post and its scene-planning job in Neon, linked by `post_id`.
2. Next.js reads the LLM endpoint, Modal proxy token credentials, and model setting, then sends them with the job and application configuration to the public Cloudflare Worker endpoint.
3. The Worker creates a durable Workflow instance using its `FRAMEFORGE_WORKFLOW` binding.
4. The Workflow calls the Modal Kimi endpoint (`/v1/chat/completions`) to plan scenes, then generates narration with Kokoro and word/phrase timings with Whisper. Whisper's measured media duration is retained as a fallback if Kokoro omits duration metadata.
5. After transcription, the Workflow calls the Modal Kimi endpoint to generate scene code using measured audio durations and structured timing data.
6. The Workflow submits scene data, Neon connection details and R2 credentials to the public Modal renderer endpoint.
7. Modal renders each scene, uploads scene/final MP4s to R2, updates Neon and posts a completion callback to the Worker.
8. The Workflow records completion and the dashboard reads job/pipeline state from Neon.

## Security and operational warnings

This intentionally omits custom endpoint authentication as requested. Public endpoints can be abused if their URLs are discovered. The `DATABASE_URL`, `MODAL_PROXY_TOKEN_ID`, `MODAL_PROXY_TOKEN_SECRET`, and R2 credentials are passed through HTTPS payloads and Workflow parameters. These credentials must never be logged or returned to browsers. Restrict access to the Next.js application itself, keep `.env.local` / `.env` private, monitor Modal usage and R2 operations, and rotate credentials if they are exposed.

The Cloudflare Worker has no app secrets or config vars; only the Workflow binding is configured in `wrangler.toml`. Modal has no Secrets attached to its API function. Modal CLI account login is only for deployment.

## Validation

Run `npm run build` after installing dependencies. Deploy Cloudflare and Modal, then test a short script end-to-end before longer jobs. Live account integration cannot be verified from this source archive alone.
