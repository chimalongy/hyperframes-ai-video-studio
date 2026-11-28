# FrameForge AI — HyperFrames scene generator

A local-first Next.js 16 application that turns a pasted narration script into individually coded motion-graphics scenes using Gemini, renders each scene with HyperFrames, then concatenates the scene MP4 files with FFmpeg.

## What it does

1. Paste a script and provide a Gemini API key.
2. Gemini plans a sequence of scenes, preserving the narration excerpts and story order.
3. Gemini is called again for each scene to write independent HTML, CSS, and JavaScript/GSAP animation code.
4. The backend writes each scene as its own HyperFrames composition.
5. HyperFrames renders each composition to MP4.
6. FFmpeg concatenates the rendered scene files into one final MP4.

No audio is included in this version.

## Requirements

- Node.js 22 or newer (HyperFrames requirement)
- npm
- FFmpeg installed and available on PATH
- Internet access while calling Gemini and loading the GSAP CDN script during rendering

Check:

```bash
node --version
npm --version
ffmpeg -version
```

Install FFmpeg:
- Windows: `winget install Gyan.FFmpeg` (or install another trusted FFmpeg build and add it to PATH)
- Ubuntu/WSL: `sudo apt update && sudo apt install ffmpeg`
- macOS: `brew install ffmpeg`

## Install and run

```bash
npm install
npm run dev
```

Open http://localhost:3000.

Paste your Gemini API key into the UI. The key is sent to the local Next.js server for Gemini calls. It is not written into generated scene HTML.

Optional model/output configuration:

```bash
cp .env.example .env.local
```

The Gemini API key is entered in the UI for this version.

## Output folder

Generated work is written under:

```text
data/
  jobs/
    <job-id>/
      scenes/
        scene-01/
          index.html
        scene-02/
          index.html
      output/
        001-scene-01.mp4
        002-scene-02.mp4
        concat-list.txt
        final-video.mp4
```

The final video can also be downloaded from the UI.

## Important implementation notes

- The app generates a separate scene implementation for every scene. There is no fixed visual scene template library.
- Scene-code generation is limited to three concurrent Gemini requests to reduce request bursts.
- The current render endpoint is synchronous. Long scripts with many scenes can exceed serverless hosting timeouts. Run this locally or on a persistent Node server for rendering.
- HyperFrames needs Node 22+ and FFmpeg.
- GSAP is loaded from jsDelivr in each scene composition. For fully offline rendering, vendor GSAP locally and update `lib/render.js`.
- FFmpeg concatenation uses stream copy. This expects all scene MP4 files to have matching codec, dimensions and frame rate; the application uses the same HyperFrames render settings for every scene.
- The download endpoint reads from the local `data/jobs` folder. This app is designed for a single local machine, not a multi-instance/serverless deployment.
- Gemini-generated code is executable JavaScript. Treat it as untrusted code. This local prototype does not implement a hardened sandbox. Do not expose it as a public service or render untrusted scripts on a sensitive machine.

## Troubleshooting

### `npx --no-install hyperframes` cannot find the command
Run `npm install` again and confirm `node_modules/.bin/hyperframes` exists. On Windows, ensure Node/npm are installed correctly.

### `ffmpeg is not recognized`
Install FFmpeg and add its `bin` folder to the system PATH. Restart the terminal and verify `ffmpeg -version`.

### HyperFrames render fails on GSAP
Check that the rendering computer has internet access to `cdn.jsdelivr.net`. For offline rendering, place a local GSAP distribution in the HyperFrames scene folder and reference it locally.

### Gemini returns malformed scene code
Retry generation. The model is instructed to return structured JSON. Very long scripts can be split into smaller parts if they exceed the model's output limits.

## Next engineering steps

For a production deployment, add:
- background render jobs and persisted job status
- per-scene retry and regeneration
- scene preview before final render
- code validation and isolated rendering (container/VM)
- local GSAP vendoring
- resumable renders and cleanup policies
- progress streaming from the render worker