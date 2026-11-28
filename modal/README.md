# FrameForge Modal video renderer

This is a **separate Modal deployment** for HyperFrames + Chromium + FFmpeg. It does not modify or replace the existing Kokoro or Whisper Modal deployments.

## What it does

- Receives generated scene HTML/CSS/JavaScript and each scene's Kokoro audio URL from Trigger.dev.
- Receives `database_url` directly as a parameter in the render payload (no Modal Secret required).
- Bundles GSAP 3.14.2 locally inside the container image, resolving it locally via `./gsap.min.js` without any external CDN dependency.
- Renders each scene with HyperFrames.
- Muxes that scene's narration with FFmpeg.
- Uploads every rendered scene MP4 directly to Cloudflare R2.
- Concatenates the scene MP4s with FFmpeg.
- Uploads the final MP4 directly to R2.
- Updates `video_job_assets` and `video_jobs` in Neon as work completes.
- Uses temporary `/tmp` storage inside the Modal container only. It does not write rendered output to the Next.js app, Vercel filesystem, or `./data`.

## 1. Install and authenticate Modal

From the project root:

```bash
python -m pip install --upgrade modal
modal setup
```

Authenticate with the Modal workspace where you want this new deployment.

## 2. Deploy directly (No Secrets Required)

No Modal secret (`frameforge-render-secrets`) or API token is required. Deploy directly:

```bash
modal deploy modal/renderer.py
```

Modal will print the deployed web endpoint URL. It will look similar to:

```text
https://YOUR-MODAL-WORKSPACE--frameforge-video-renderer-api.modal.run
```

Copy the base URL into `MODAL_RENDER_API_URL` in `.env.local` and the Trigger.dev project's environment. Do not append `/render` or `/status` to the environment value.

## 3. Configure the application and Trigger.dev

Set this value in `.env.local` and in the Trigger.dev environment:

```env
MODAL_RENDER_API_URL=https://YOUR-MODAL-WORKSPACE--frameforge-video-renderer-api.modal.run
```

The Trigger.dev task also needs `DATABASE_URL`, `KOKORO_API_URL`, `WHISPER_API_URL`, `KOKORO_VOICE`, `KOKORO_SPEED`, `WHISPER_LANGUAGE`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, and `R2_PUBLIC_URL`.

Trigger.dev forwards `database_url` and `r2_credentials` to the Modal renderer dynamically per render job.

## 4. Test the deployment

Health check:

```bash
curl https://YOUR-MODAL-WORKSPACE--frameforge-video-renderer-api.modal.run/health
```

The render API is called automatically by Trigger.dev. It exposes:

- `POST /render` — submit a job with `database_url`, `settings`, `scenes`, and `r2_credentials`. Returns a Modal call ID.
- `GET /status/{jobId}` — read job status directly from Neon using the job's database URL.

## Resource settings

The initial worker is configured for 4 CPUs, 16 GB memory, a 1-hour timeout and at most 2 concurrent render containers. Adjust these values in `renderer.py` after measuring actual render duration and memory use.

## Notes

- GSAP 3.14.2 is bundled inside the container at `/opt/gsap/gsap.min.js` and resolved via `./gsap.min.js`. Headless Chromium never makes outbound requests to jsDelivr CDN during rendering.
- HyperFrames CLI is pinned to `0.9.102` to match the app's prior dependency version.
- The image installs Node.js 22+, FFmpeg and the browser libraries, then downloads the HyperFrames-managed browser during image build.
- Each scene uses a deterministic R2 object key. If a Trigger.dev retry happens after a scene upload, the Modal renderer reuses that scene from R2 rather than rendering it again.
- Audio URLs must use the HTTPS hostname configured by `R2_PUBLIC_URL`.
