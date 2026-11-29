"""FrameForge's dedicated HyperFrames + FFmpeg rendering service for Modal.

Deploy from the repository root with:
    modal deploy modal/renderer.py

DATABASE_URL is passed directly as a parameter in the render payload from Trigger.dev,
eliminating the need for a Modal Secret. R2 credentials are supplied by Trigger.dev
in the POST /render payload and are never logged.

GSAP 3.14.2 is bundled directly into the container image at /opt/gsap/gsap.min.js
and copied to each scene's composition directory so HyperFrames and Chromium resolve
it locally (via ./gsap.min.js) without any external CDN network dependencies.
"""

import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

import modal

APP_NAME = "frameforge-video-renderer"
MAX_SCENES = 40
MAX_SCENE_DURATION = 180

app = modal.App(APP_NAME)

# HyperFrames requires Node.js 22+ and FFmpeg.
# Bundles GSAP 3.14.2 into /opt/gsap/gsap.min.js for offline, deterministic rendering.
image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install(
        "curl",
        "ca-certificates",
        "gnupg",
        "ffmpeg",
        "fonts-liberation",
        "fonts-noto-color-emoji",
        "libnss3",
        "libatk1.0-0",
        "libatk-bridge2.0-0",
        "libx11-xcb1",
        "libxcomposite1",
        "libxdamage1",
        "libxrandr2",
        "libgbm1",
        "libasound2",
        "libpangocairo-1.0-0",
        "libpango-1.0-0",
        "libcairo2",
        "libxshmfence1",
        "libgtk-3-0",
        "libdrm2",
        "libxkbcommon0",
        "libatspi2.0-0",
        "libcups2",
    )
    .run_commands(
        "curl -fsSL https://deb.nodesource.com/setup_22.x | bash -",
        "apt-get install -y nodejs",
        "npm install --global hyperframes@0.9.102 gsap@3.14.2",
        "mkdir -p /opt/gsap",
        "cp \"$(npm root -g)/gsap/dist/gsap.min.js\" /opt/gsap/gsap.min.js || cp \"$(npm root -g)/hyperframes/dist/vendor/npm/gsap@3.14.2/dist/gsap.min.js\" /opt/gsap/gsap.min.js",
        "hyperframes telemetry disable",
        "hyperframes browser ensure",
        "node --version",
        "hyperframes --version",
        "ffmpeg -version | head -n 1",
        "test -f /opt/gsap/gsap.min.js && echo 'GSAP bundle verified.'",
    )
    .pip_install("boto3", "psycopg[binary]")
)

api_image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install("fastapi[standard]", "psycopg[binary]")
)

# Modal Dict mapping jobId -> database_url to enable status queries without secrets
job_databases = modal.Dict.from_name("frameforge-job-db", create_if_missing=True)


def _db_connection(database_url: str):
    import psycopg

    if not database_url or not database_url.strip():
        raise RuntimeError("database_url is missing or empty.")
    return psycopg.connect(database_url.strip())


def _update_job(database_url: str, job_id: str, stage: str, progress: dict[str, Any], status: str = "running") -> None:
    with _db_connection(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """UPDATE video_jobs
                   SET status = %s, stage = %s, progress = %s::jsonb, updated_at = NOW()
                   WHERE id = %s""",
                (status, stage, json.dumps(progress), job_id),
            )
            if cur.rowcount != 1:
                raise RuntimeError(f"Video job {job_id} was not found in Neon.")


def _save_asset(
    database_url: str,
    job_id: str,
    scene_id: str | None,
    asset_type: str,
    url: str | None,
    storage_key: str | None,
    metadata: dict[str, Any],
) -> None:
    """Update existing matching asset rows, inserting one if none exist."""
    with _db_connection(database_url) as conn:
        with conn.cursor() as cur:
            cur.execute(
                """UPDATE video_job_assets
                   SET url = %s, storage_key = %s, metadata = %s::jsonb
                   WHERE job_id = %s
                     AND scene_id IS NOT DISTINCT FROM %s
                     AND asset_type = %s""",
                (url, storage_key, json.dumps(metadata), job_id, scene_id, asset_type),
            )
            if cur.rowcount == 0:
                cur.execute(
                    """INSERT INTO video_job_assets
                       (job_id, scene_id, asset_type, url, storage_key, metadata)
                       VALUES (%s, %s, %s, %s, %s, %s::jsonb)""",
                    (job_id, scene_id, asset_type, url, storage_key, json.dumps(metadata)),
                )


def _r2_client(credentials: dict[str, Any]):
    import boto3

    required = ("account_id", "access_key_id", "secret_access_key", "bucket", "public_url")
    missing = [key for key in required if not credentials.get(key)]
    if missing:
        raise ValueError(f"Missing R2 credential fields: {', '.join(missing)}")
    client = boto3.client(
        "s3",
        region_name="auto",
        endpoint_url=f"https://{credentials['account_id']}.r2.cloudflarestorage.com",
        aws_access_key_id=credentials["access_key_id"],
        aws_secret_access_key=credentials["secret_access_key"],
    )
    return client, str(credentials["bucket"]), str(credentials["public_url"]).rstrip("/")


def _public_url(base_url: str, key: str) -> str:
    return f"{base_url}/{urllib.parse.quote(key, safe='/')}"


def _safe_id(value: Any) -> str:
    result = re.sub(r"[^a-zA-Z0-9_-]", "", str(value or ""))
    if not result or len(result) > 80:
        raise ValueError("Scene IDs must contain 1-80 letters, numbers, underscores or hyphens.")
    return result


def _validate_audio_url(audio_url: str, public_url: str) -> None:
    parsed = urllib.parse.urlparse(audio_url)
    allowed = urllib.parse.urlparse(public_url)
    if parsed.scheme != "https" or not parsed.hostname or parsed.hostname != allowed.hostname:
        raise ValueError("Scene audio URLs must be HTTPS URLs on the configured R2 public domain.")


def _download(url: str, destination: Path, public_url: str) -> None:
    _validate_audio_url(url, public_url)
    request = urllib.request.Request(url, headers={"User-Agent": "FrameForge-Modal-Renderer/1.0"})
    with urllib.request.urlopen(request, timeout=120) as response, destination.open("wb") as output:
        shutil.copyfileobj(response, output)


def _scene_html(scene: dict[str, Any], settings: dict[str, int]) -> str:
    scene_id = _safe_id(scene.get("id"))
    duration = float(scene.get("duration") or 0)
    if not 1 <= duration <= MAX_SCENE_DURATION:
        raise ValueError(f"Invalid duration for scene {scene_id}: {duration}")
    code = scene.get("code") or {}
    for field in ("html", "css", "javascript"):
        if not isinstance(code.get(field), str) or not code[field].strip():
            raise ValueError(f"Scene {scene_id} is missing code.{field}.")

    # Sanitize any lingering CDN script references in the generated code to use the local bundled GSAP file
    cdn_pattern = r'https?://(?:cdn\.jsdelivr\.net/npm|cdnjs\.cloudflare\.com/ajax/libs)/gsap@[^"\']+/dist/gsap(?:\.min)?\.js'
    clean_html = re.sub(cdn_pattern, './gsap.min.js', code['html'])
    clean_js = re.sub(cdn_pattern, './gsap.min.js', code['javascript'])

    width, height = settings["width"], settings["height"]
    return f"""<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{scene_id}</title>
<script src="./gsap.min.js"></script>
<style>
*{{box-sizing:border-box}}
html,body{{margin:0;width:100%;height:100%;overflow:hidden;background:#080a0f}}
#{scene_id}-stage{{position:relative;width:{width}px;height:{height}px;overflow:hidden;background:#080a0f;color:#f5f7fb}}
{code['css']}
</style>
</head>
<body>
<div id="root" data-composition-id="{scene_id}" data-start="0" data-duration="{duration}" data-width="{width}" data-height="{height}">
  <div id="{scene_id}-stage">{clean_html}</div>
</div>
<script>
window.__timelines = window.__timelines || {{}};
{clean_js}
</script>
</body>
</html>"""


def _run(command: list[str], cwd: Path, timeout: int = 1800) -> str:
    completed = subprocess.run(
        command,
        cwd=str(cwd),
        capture_output=True,
        text=True,
        timeout=timeout,
        check=False,
        env=os.environ.copy(),
    )
    if completed.returncode != 0:
        details = (completed.stderr or completed.stdout or "")[-7000:]
        raise RuntimeError(f"Command failed ({completed.returncode}): {' '.join(command)}\n{details}")
    return completed.stdout.strip()


def _probe_duration(video_path: Path) -> float | None:
    try:
        value = _run(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(video_path)],
            video_path.parent,
            timeout=60,
        )
        return round(float(value), 3)
    except Exception:
        return None


@app.function(
    image=image,
    cpu=4,
    memory=16384,
    timeout=3600,
    max_containers=2,
)
def render_job(payload: dict[str, Any]) -> dict[str, Any]:
    job_id = str(payload.get("jobId") or "")
    if not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", job_id):
        raise ValueError("Invalid jobId.")

    database_url = payload.get("database_url") or payload.get("databaseUrl")
    if not database_url:
        raise ValueError("database_url must be provided in payload.")

    scenes = payload.get("scenes")
    if not isinstance(scenes, list) or not scenes or len(scenes) > MAX_SCENES:
        raise ValueError(f"A render must contain between 1 and {MAX_SCENES} scenes.")

    incoming_settings = payload.get("settings") or {}
    settings = {
        "width": int(incoming_settings.get("width") or 1080),
        "height": int(incoming_settings.get("height") or 1920),
        "fps": int(incoming_settings.get("fps") or 30),
    }
    if settings["width"] not in (1080, 1920) or settings["height"] not in (1080, 1920):
        raise ValueError("Unsupported video dimensions.")
    if settings["fps"] not in (24, 30, 60):
        raise ValueError("FPS must be 24, 30 or 60.")

    credentials = payload.get("r2_credentials") or {}
    s3, bucket, public_base = _r2_client(credentials)
    root = Path(tempfile.mkdtemp(prefix=f"frameforge-{job_id[:12]}-"))
    scene_files: list[Path] = []
    scene_results: list[dict[str, Any]] = []
    final_key = f"frameforge/jobs/{job_id}/output/final-video.mp4"

    try:
        _update_job(database_url, job_id, "rendering_scenes", {"completedScenes": 0, "totalScenes": len(scenes), "percentage": 0})

        for index, scene in enumerate(scenes):
            scene_id = _safe_id(scene.get("id"))
            audio = scene.get("audio") or {}
            audio_url = audio.get("url")
            if not audio_url:
                raise ValueError(f"Scene {scene_id} has no narration audio URL.")
            _validate_audio_url(str(audio_url), public_base)

            scene_key = f"frameforge/jobs/{job_id}/scenes/{index + 1:03d}-{scene_id}.mp4"
            scene_path = root / f"{index + 1:03d}-{scene_id}.mp4"
            reused = False
            try:
                s3.head_object(Bucket=bucket, Key=scene_key)
                s3.download_file(bucket, scene_key, str(scene_path))
                reused = True
            except Exception as error:
                from botocore.exceptions import ClientError
                if not isinstance(error, ClientError):
                    raise
                code = str(error.response.get("Error", {}).get("Code", ""))
                if code not in ("404", "NoSuchKey", "NotFound"):
                    raise

            audio_duration = float(audio.get("duration") or 0)
            planned_duration = float(scene.get("duration") or 0)
            duration = max(planned_duration, audio_duration)
            if not 1 <= duration <= MAX_SCENE_DURATION:
                raise ValueError(f"Scene {scene_id} duration is outside 1-{MAX_SCENE_DURATION} seconds.")

            if not reused:
                scene_dir = root / f"composition-{index + 1:03d}"
                scene_dir.mkdir(parents=True, exist_ok=True)

                # Copy bundled local GSAP file into the scene composition directory
                # so HyperFrames' static server and Chromium resolve it without external CDN calls.
                gsap_copied = False
                for candidate in (
                    Path("/opt/gsap/gsap.min.js"),
                    Path("/usr/lib/node_modules/gsap/dist/gsap.min.js"),
                    Path("/usr/local/lib/node_modules/gsap/dist/gsap.min.js"),
                    Path("/usr/lib/node_modules/hyperframes/dist/vendor/npm/gsap@3.14.2/dist/gsap.min.js"),
                    Path("/usr/local/lib/node_modules/hyperframes/dist/vendor/npm/gsap@3.14.2/dist/gsap.min.js"),
                ):
                    if candidate.exists():
                        shutil.copyfile(candidate, scene_dir / "gsap.min.js")
                        gsap_copied = True
                        break
                if not gsap_copied:
                    raise RuntimeError("Could not find bundled gsap.min.js to include in scene composition.")

                render_scene = dict(scene)
                render_scene["duration"] = duration
                (scene_dir / "index.html").write_text(_scene_html(render_scene, settings), encoding="utf-8")
                raw_video = scene_dir / "scene-video.mp4"
                _run(
                    ["hyperframes", "render", "--output", str(raw_video), "--fps", str(settings["fps"]), "--quality", "high"],
                    scene_dir,
                    timeout=max(600, int(duration * settings["fps"] * 3)),
                )
                if not raw_video.exists() or raw_video.stat().st_size == 0:
                    raise RuntimeError(f"HyperFrames did not produce a video for {scene_id}.")

                audio_path = scene_dir / "narration-audio"
                _download(str(audio_url), audio_path, public_base)
                _run(
                    [
                        "ffmpeg", "-y", "-i", str(raw_video), "-i", str(audio_path),
                        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy",
                        "-c:a", "aac", "-b:a", "192k", "-af", "apad",
                        "-shortest", "-movflags", "+faststart", str(scene_path),
                    ],
                    scene_dir,
                    timeout=600,
                )
                if not scene_path.exists() or scene_path.stat().st_size == 0:
                    raise RuntimeError(f"FFmpeg did not produce a muxed video for {scene_id}.")
                s3.upload_file(
                    str(scene_path), bucket, scene_key,
                    ExtraArgs={"ContentType": "video/mp4", "ContentDisposition": "inline", "CacheControl": "public, max-age=31536000, immutable"},
                )

            scene_url = _public_url(public_base, scene_key)
            scene_bytes = scene_path.stat().st_size
            actual_duration = _probe_duration(scene_path) or duration
            _save_asset(
                database_url,
                job_id,
                scene_id,
                "rendered_scene",
                scene_url,
                scene_key,
                {
                    "sceneIndex": index + 1,
                    "title": str(scene.get("title") or scene_id),
                    "duration": actual_duration,
                    "bytes": scene_bytes,
                    "width": settings["width"],
                    "height": settings["height"],
                    "fps": settings["fps"],
                    "reusedFromR2": reused,
                },
            )
            scene_files.append(scene_path)
            scene_results.append({
                "sceneId": scene_id,
                "url": scene_url,
                "storageKey": scene_key,
                "duration": actual_duration,
                "bytes": scene_bytes,
            })
            completed = index + 1
            _update_job(
                database_url,
                job_id,
                "rendering_scenes",
                {"completedScenes": completed, "totalScenes": len(scenes), "percentage": int(completed / len(scenes) * 85), "currentScene": scene_id},
            )

        _update_job(database_url, job_id, "assembling_video", {"completedScenes": len(scenes), "totalScenes": len(scenes), "percentage": 90})
        concat_file = root / "concat-list.txt"
        concat_file.write_text(
            "\n".join("file '" + str(path).replace("'", "'\\''") + "'" for path in scene_files),
            encoding="utf-8",
        )
        final_path = root / "final-video.mp4"
        _run(
            [
                "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(concat_file),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(final_path),
            ],
            root,
            timeout=1800,
        )
        if not final_path.exists() or final_path.stat().st_size == 0:
            raise RuntimeError("FFmpeg did not produce the final video.")

        _update_job(database_url, job_id, "uploading_final_video", {"completedScenes": len(scenes), "totalScenes": len(scenes), "percentage": 95})
        s3.upload_file(
            str(final_path), bucket, final_key,
            ExtraArgs={"ContentType": "video/mp4", "ContentDisposition": 'attachment; filename="generated-video.mp4"', "CacheControl": "public, max-age=31536000, immutable"},
        )
        final_url = _public_url(public_base, final_key)
        final_bytes = final_path.stat().st_size
        final_duration = _probe_duration(final_path)
        result = {
            "success": True,
            "jobId": job_id,
            "finalUrl": final_url,
            "storageKey": final_key,
            "bytes": final_bytes,
            "duration": final_duration,
            "totalScenes": len(scenes),
            "sceneVideos": scene_results,
        }
        _save_asset(database_url, job_id, None, "final_video", final_url, final_key, {"bytes": final_bytes, "duration": final_duration, "totalScenes": len(scenes)})
        with _db_connection(database_url) as conn:
            with conn.cursor() as cur:
                cur.execute(
                    """UPDATE video_jobs
                       SET status = 'completed', stage = 'completed', progress = %s::jsonb,
                           result = %s::jsonb, error = NULL, updated_at = NOW()
                       WHERE id = %s""",
                    (json.dumps({"completedScenes": len(scenes), "totalScenes": len(scenes), "percentage": 100}), json.dumps(result), job_id),
                )
        return result
    except Exception as error:
        try:
            with _db_connection(database_url) as conn:
                with conn.cursor() as cur:
                    cur.execute(
                        """UPDATE video_jobs SET status = 'failed', stage = 'failed', error = %s,
                           updated_at = NOW() WHERE id = %s""",
                        (str(error)[:8000], job_id),
                    )
        except Exception:
            pass
        raise
    finally:
        shutil.rmtree(root, ignore_errors=True)


@app.function(
    image=api_image,
    timeout=120,
    min_containers=0,
)
@modal.asgi_app()
def api():
    from fastapi import FastAPI, Header, HTTPException, Request
    from psycopg.rows import dict_row

    web = FastAPI(title="FrameForge Modal Renderer", version="1.0.0")

    @web.get("/health")
    def health():
        return {"success": True, "service": APP_NAME}

    @web.post("/render")
    async def submit_render(request: Request):
        try:
            payload = await request.json()
        except Exception:
            raise HTTPException(status_code=400, detail="Request body must be valid JSON.")

        job_id = str(payload.get("jobId") or "")
        scenes = payload.get("scenes")
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", job_id):
            raise HTTPException(status_code=400, detail="Invalid jobId.")
        if not isinstance(scenes, list) or not 1 <= len(scenes) <= MAX_SCENES:
            raise HTTPException(status_code=400, detail=f"scenes must contain 1-{MAX_SCENES} items.")
        if not isinstance(payload.get("r2_credentials"), dict):
            raise HTTPException(status_code=400, detail="r2_credentials are required.")

        database_url = (
            payload.get("database_url")
            or payload.get("databaseUrl")
            or request.headers.get("x-database-url")
        )
        if not database_url:
            raise HTTPException(status_code=400, detail="database_url is required as a parameter in the render payload.")

        payload["database_url"] = database_url
        job_databases[job_id] = database_url

        try:
            with _db_connection(database_url) as conn:
                with conn.cursor(row_factory=dict_row) as cur:
                    cur.execute("SELECT status, modal_call_id FROM video_jobs WHERE id = %s FOR UPDATE", (job_id,))
                    row = cur.fetchone()
                    if not row:
                        raise HTTPException(status_code=404, detail="Video job not found in Neon.")
                    if row["status"] == "completed":
                        return {"success": True, "jobId": job_id, "status": "completed", "alreadyCompleted": True}
                    if row["modal_call_id"] and row["status"] != "failed":
                        return {"success": True, "jobId": job_id, "status": "running", "callId": row["modal_call_id"]}
                    call = render_job.spawn(payload)
                    cur.execute(
                        """UPDATE video_jobs SET modal_call_id = %s, status = 'running',
                           stage = 'render_queued', error = NULL, updated_at = NOW() WHERE id = %s""",
                        (call.object_id, job_id),
                    )
            return {"success": True, "jobId": job_id, "status": "queued", "callId": call.object_id}
        except HTTPException:
            raise
        except Exception as error:
            raise HTTPException(status_code=500, detail=f"Could not submit render job: {error}")

    @web.get("/status/{job_id}")
    def render_status(
        job_id: str,
        database_url: str | None = None,
        x_database_url: str | None = Header(default=None),
    ):
        if not re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", job_id):
            raise HTTPException(status_code=400, detail="Invalid jobId.")

        effective_db_url = database_url or x_database_url or job_databases.get(job_id)
        if not effective_db_url:
            raise HTTPException(
                status_code=400,
                detail="database_url parameter is required to query render status.",
            )

        try:
            with _db_connection(effective_db_url) as conn:
                with conn.cursor(row_factory=dict_row) as cur:
                    cur.execute(
                        "SELECT id, status, stage, progress, result, error, modal_call_id, updated_at FROM video_jobs WHERE id = %s",
                        (job_id,),
                    )
                    row = cur.fetchone()
            if not row:
                raise HTTPException(status_code=404, detail="Video job not found.")

            if row["status"] in ("completed", "failed"):
                try:
                    del job_databases[job_id]
                except Exception:
                    pass

            return {
                "jobId": row["id"],
                "status": row["status"],
                "stage": row["stage"],
                "progress": row["progress"],
                "result": row["result"],
                "error": row["error"],
                "callId": row["modal_call_id"],
            }
        except HTTPException:
            raise
        except Exception as error:
            raise HTTPException(status_code=500, detail=f"Could not read render status: {error}")

    return web
