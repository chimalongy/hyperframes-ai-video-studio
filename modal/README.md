# FrameForge Modal renderer

This renderer has **no Modal Secrets and no custom authentication token**. The `/render`, `/status`, and `/cancel` endpoints are public. The Next.js application passes rendering configuration from its environment through the Cloudflare Workflow and into Modal as request parameters. Groq credentials are stored in Neon and are not sent to Modal.

## Deploy

Install the Modal CLI and authenticate your Modal account for deployment (this is the normal developer account login, not an application secret):

```bash
pip install modal
modal setup
modal deploy modal/renderer.py
```

Copy the deployed API base URL into the Next.js application's `MODAL_RENDER_API_URL`. Do not add `/render`, `/status`, or `/cancel`.

The Pipeline page's **Cancel render** action calls `/cancel` to stop the active Modal function call.

## Runtime parameters

The Cloudflare Workflow sends `database_url`, `scenes`, `settings`, `r2_credentials`, `callback_url` and `workflow_id` in the `/render` JSON body. The renderer uses those values for the job and does not read Modal Secrets or environment-based credentials.

Each scene renders for at least the measured narration duration. If its animation ends earlier, the final video frame is held until the audio finishes rather than cutting off the narration.

Rendered scene and final-video objects use content-based keys, so changing scene code, audio, or render settings produces fresh output instead of reusing stale clips.

## Important security note

Because there is no endpoint authentication, anyone who discovers the public Modal URL can attempt to submit or cancel render jobs. Keep the URL private where possible, set strict usage/budget alerts on Modal and R2, and consider network-level restrictions if you later decide to add access control. Credentials passed as request parameters are visible to the services handling the request and may appear in request metadata; do not expose them in logs or browser code.
