# ReType Studio — motion edition

Remix Studio is a local-first typography and motion-graphics editor. It keeps the original JSON-based workflow: use your existing AI workflow outside the app, paste its JSON layer map into **Build layers**, and continue editing here. There is **no AI API key, model endpoint, or AI service dependency** in this project.

This version adds:

- A Vite development server around the existing HTML/CSS/JavaScript editor.
- Per-layer animation presets and start/duration controls.
- A frame-based preview timeline with play, pause, stop, and scrubbing.
- Portrait 9:16, square 1:1, landscape 16:9, and source-size export profiles.
- Music upload, preview playback, volume control, and audio in the final export.
- Editable `.remix` project save/open, including the background and optional music file.
- H.264 MP4 export through a local Node + Remotion render server.
- Local browser recovery for the last saved working state.

## Requirements

- Node.js 20 or newer
- npm 10 or newer
- A desktop OS with Chromium-compatible rendering support

## Run locally

```bash
npm install
npm run dev
```

Open the Vite URL printed in the terminal (normally `http://localhost:5173`). The render API runs locally on port `3001`.

The first MP4 export bundles the Remotion composition and may take longer than later exports. The renderer uses a local Chromium browser and FFmpeg tooling. If your platform needs extra Chromium libraries, follow the official Remotion renderer setup guide: https://www.remotion.dev/docs/renderer.

## Existing JSON workflow

1. Open a reference image or use one of the examples.
2. Select **Build layers**.
3. Copy the generated prompt into your preferred AI chat, attach the reference there, and request valid JSON.
4. Paste the JSON response into the app and import the editable layers.
5. Choose a layer and set its animation preset, start time, and duration in the right-hand inspector.
6. Use the timeline to preview and scrub the composition.
7. Add a music file and adjust its volume.
8. Choose **Export video** to render an MP4. Use **PNG** to export a still frame, and **Save project** to keep an editable `.remix` file.

## Project format

A `.remix` file is JSON with an embedded PNG background, layer data, motion timing, project dimensions, FPS, duration, and optionally an embedded audio data URL. The video renderer receives the same JSON model plus uploaded binary assets; it does not call an AI service.

The existing layer-import prompt now describes optional per-layer motion metadata. The app accepts `motion` or `animation`; omit it for a static layer. Time can be supplied as frame counts (`startFrame`, `durationFrames`) or seconds (`startSeconds`, `durationSeconds`). Each layer may have:

```json
{
  "motion": {
    "preset": "fade-up",
    "startFrame": 0,
    "durationFrames": 24
  }
}
```

Supported presets: `none`, `fade`, `fade-up`, `slide-left`, `slide-right`, `zoom-in`, `pop`, `wipe`, `typewriter`, and `float`.

## Renderer architecture

- **Frontend:** Existing DOM/canvas editor served by Vite.
- **Local API:** Express server in `server/index.mjs`.
- **Video composition:** React component in `src/remotion/RemixVideo.jsx`.
- **MP4 rendering:** `@remotion/bundler` + `@remotion/renderer` using H.264 video and AAC audio when a music track is present.

The Remotion packages are pinned to the same version (`4.0.551`) to avoid package-version mismatches. Review the current Remotion licence before distributing or deploying a commercial product: https://www.remotion.dev/license.

## Notes / current limitations

- The editor is still a single-scene compositor. Multi-scene sequencing, multiple music/voice tracks, audio trimming, waveform display, transitions between scenes, and cloud rendering are follow-on work.
- The working canvas keeps the imported design's original aspect ratio. A different export ratio is letterboxed at render time; a live safe-area/output-frame preview and crop/reposition controls are not included yet.
- Animation preview and MP4 export use the same preset definitions, but the canvas editor and browser typography renderer are not pixel-identical. Validate font availability on the machine used for rendering.
- The music file loops when it is shorter than the composition and is cut at the video duration; there is no audio clip-trimming UI yet. Local recovery saves the design background and layers but does not embed the audio file—use **Save project** to package music with the editable project.
- Uploaded images, fonts, and music should be used only where you have the rights to use them.
- Rendered assets are stored under `storage/`. Remove them periodically if you generate many videos.
