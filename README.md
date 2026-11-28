# FrameForge AI — HyperFrames + audio pipeline

This version adds persistent job records, Trigger.dev orchestration, Kokoro scene narration, Whisper word timestamps, and Cloudflare R2 asset storage. The existing Modal deployments are called through their existing HTTP APIs and are not modified.

## Pipeline

1. Next.js queues a `generate-scenes` Trigger.dev task. The task calls Gemini to plan scenes and generate independent HTML/CSS/GSAP code, then saves the result in Neon.
2. When you render, Next.js persists the video job and complete scene payload in Neon, then starts the `generate-video` Trigger.dev task.
3. Trigger.dev calls the existing Kokoro `/bulk-generate` endpoint once per job. Every scene uses the same `KOKORO_VOICE` and `KOKORO_SPEED`.
4. Trigger.dev sends each returned audio URL to the existing Whisper `/transcribe` endpoint and persists transcripts/word timestamps in Neon.
5. Trigger.dev calls the app's renderer. HyperFrames renders each scene; FFmpeg muxes that scene's WAV narration and assembles the MP4.
6. Trigger.dev uploads the final MP4 to Cloudflare R2 and records its public URL in Neon.

## Requirements

- Node.js 22+
- Neon PostgreSQL database
- Trigger.dev account/project
- Cloudflare R2 bucket and an R2 API token with read/write object access
- Existing Kokoro and Whisper Modal endpoints
- FFmpeg installed on the machine running the Next.js renderer
- HyperFrames' browser/runtime dependencies installed as documented by HyperFrames

## Setup

1. Create a Neon database.
2. Run `db/schema.sql` against that database.
3. Copy `.env.example` to `.env.local` and configure all values. Set `APP_BASE_URL` to a URL reachable from Trigger.dev workers (a localhost URL will not work from Trigger.dev Cloud).
4. Keep secrets server-side. Do not commit `.env.local`. The user-provided Gemini key is included in the Trigger.dev task payload so the worker can call Gemini; restrict access to Trigger.dev runs and payloads accordingly.
5. Install packages:

   ```bash
   npm install
   ```

6. Configure the same required environment variables in the Trigger.dev project. At minimum this includes `DATABASE_URL`, `APP_BASE_URL`, `KOKORO_API_URL`, `WHISPER_API_URL`, `KOKORO_VOICE`, `KOKORO_SPEED`, `WHISPER_LANGUAGE`, and the four R2 settings.
7. Initialize/deploy Trigger.dev:

   ```bash
   npx trigger.dev@latest dev
   # or
   npx trigger.dev@latest deploy
   ```

8. Run the Next.js app:

   ```bash
   npm run dev
   ```

## Database

`scene_generation_jobs` persists Trigger.dev scene-generation status, result and errors. `video_jobs` persists render-job status, stage, progress, scene plans/code, result and errors. `video_job_assets` persists audio URLs, transcript data, word-level timing data and final video URL. The schema is in `db/schema.sql`; rerun it to create the scene-generation table.

## Important deployment note: renderer reachability

The Trigger.dev worker calls `APP_BASE_URL/api/render` and `APP_BASE_URL/api/download`. This URL must be publicly reachable by Trigger.dev and protected behind your deployment's authentication/network controls. The renderer still runs on the Next.js host because HyperFrames/Chromium/FFmpeg are local process dependencies. Do not set `APP_BASE_URL=http://localhost:3000` for a cloud Trigger.dev worker.

## Audio behavior and timing

- Voice and speed are consistent across scenes via one Kokoro bulk request.
- Audio is generated per scene, so the speaker identity is consistent but prosody can reset at each scene boundary; this is not one uninterrupted TTS utterance.
- Whisper word timings are saved in Neon for future word-level animation synchronization.
- Scene video duration is extended to at least the returned audio duration. Audio is muxed into the corresponding scene video.
- The existing Whisper deployment saves the downloaded file with an `.mp4` temporary suffix even for WAV URLs. This integration uses its current endpoint as requested; verify WAV transcription against your live deployment before production use.

## Local rendering output

The renderer stores intermediate files under `data/jobs/<job-id>/` and the final MP4 under `output/final-video.mp4`. The final video is also uploaded by Trigger.dev to `R2_PUBLIC_URL/frameforge/jobs/<job-id>/output/final-video.mp4`.

## Environment variables

See `.env.example`. Never put R2 secrets, Neon credentials or Trigger.dev secret keys in browser code or client-side local storage.

## Limitations / operational checks

- The Next.js renderer endpoint is a long-running HTTP request. Your hosting platform must allow a request duration long enough for all scenes. Use a persistent Node server or move the renderer to a dedicated worker if your host imposes short request timeouts.
- The generated scene JavaScript is executable code. The existing renderer does not provide a hardened sandbox; do not expose arbitrary untrusted scene code to a public multi-tenant service.
- Kokoro `/bulk-generate` is one sequential operation in the existing Modal deployment. Trigger.dev retries the workflow, but a network interruption after successful R2 uploads can lead to repeated synthesis unless the task reconciles existing objects.
- Audio URL must be publicly reachable by the Whisper deployment and by the renderer host.
- Test WAV support with the current Whisper endpoint, because the supplied deployment code uses an `.mp4` temporary filename for downloaded input.
- No live Modal deployment calls, production credentials, database migrations, or full HyperFrames render were executed during packaging.
