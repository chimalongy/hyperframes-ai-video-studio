# FrameForge AI — Cloudflare Workflows + Modal

FrameForge runs its orchestration on Cloudflare Workflows, uses Gemini for scene planning and code generation, Kokoro for narration, Whisper for transcription, Modal for HyperFrames/FFmpeg rendering, Neon for job state, and Cloudflare R2 for media storage. Trigger.dev is not used.

## Credential model requested for this project

All application credentials and service URLs are configured **only in the Next.js application's environment** (`.env.local` locally, or the equivalent application environment settings when hosted). The Next.js server packages these values into the request payload sent to the Cloudflare Worker. The Worker passes the same runtime configuration into Workflow parameters; the Workflow passes the required database and R2 values to Modal as request parameters.

- No Cloudflare Worker secrets are required.
- No Cloudflare custom bearer token is used.
- No Modal Secrets are required.
- No Modal custom API token is used.
- Cloudflare's normal account authentication is still required to deploy the Worker and bind its Workflow.

**Security trade-off:** the Worker start/status/callback endpoints and Modal render/status endpoints are public and have no custom authentication. Anyone who discovers their URLs may submit jobs, send fake callbacks, or consume resources. Credentials travel in HTTPS request/workflow payloads. Do not publish the URLs or expose them to browser JavaScript. This architecture follows the requested no-secret/no-token design but is less secure than authenticated endpoints.

## Environment variables

Copy `.env.example` to `.env.local` and fill in every value. Do not create `cloudflare/.dev.vars`, Worker secrets, or Modal Secrets.

```env
DATABASE_URL=postgresql://...
CLOUDFLARE_WORKFLOWS_URL=https://YOUR-WORKER.workers.dev
GEMINI_API_KEY=...
GEMINI_MODEL=gemini-2.5-flash
KOKORO_API_URL=https://...
KOKORO_VOICE=af_heart
KOKORO_SPEED=1
WHISPER_API_URL=https://...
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

Run `db/schema.sql` against the Neon database before starting the application. The schema extends the existing job/asset tables for Workflow IDs and pipeline progress; it does not introduce a separate queue database.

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

The Studio submits jobs to `/api/generate` and `/api/jobs`. The Pipeline page at `/pipeline` displays each stage, per-scene work, status and errors, and allows individual stages to be retriggered.

## Runtime flow

1. Next.js creates the Neon job record.
2. Next.js sends the job and application environment configuration to the public Cloudflare Worker endpoint.
3. The Worker creates a durable Workflow instance using its `FRAMEFORGE_WORKFLOW` binding.
4. The Workflow calls Gemini, Kokoro and Whisper using the supplied parameters.
5. The Workflow submits scene data, Neon connection details and R2 credentials to the public Modal renderer endpoint.
6. Modal renders each scene, uploads scene/final MP4s to R2, updates Neon and posts a completion callback to the Worker.
7. The Workflow records completion and the dashboard reads job/pipeline state from Neon.

## Security and operational warnings

This intentionally omits custom endpoint authentication as requested. Public endpoints can be abused if their URLs are discovered. The `DATABASE_URL`, Gemini key and R2 credentials are passed through HTTPS payloads and Workflow parameters. They must never be logged, returned to browsers, or committed to source control. Restrict access to the Next.js application itself, keep `.env.local` private, monitor Modal usage and R2 operations, and rotate credentials if they are exposed.

The Cloudflare Worker has no app secrets or config vars; only the Workflow binding is configured in `wrangler.toml`. Modal has no Secrets attached to its API function. Modal CLI account login is only for deployment.

## Validation

Run `npm run build` after installing dependencies. Deploy Cloudflare and Modal, then test a short script end-to-end before longer jobs. Live account integration cannot be verified from this source archive alone.
