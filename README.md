# **Trdr — TETR.IO Renderer**

**Trdr (TETR.IO Renderer)** is a customizable replay-to-video renderer for TETR.IO. It converts `.ttr` and `.ttrm` replay files into high-quality `.mp4` videos using TETR.IO's native rendering and audio engines.

By utilizing the original WebGL/PixiJS and WebAudio engines, Trdr aims to preserve the authentic TETR.IO gameplay experience in rendered videos, without unnecessary replay interface elements.

---

## **Features**

- **Native Rendering** — Uses TETR.IO's original WebGL/PixiJS rendering engine.
- **Original Audio** — Uses the native WebAudio engine for authentic audio playback.
- **Clean Output** — Removes replay interface elements, including replay controls (`#replaytools`), chat, notifications, and tooltips.
- **Customizable Rendering** — Configure resolution, frame rate, graphics quality, and other rendering options.
- **Round Selection** — Render all rounds or select specific rounds to include in the output.
- **Visual Customization** — Adjust background, board, grid, ghost opacity, board size, particles, bloom, chromatic aberration, flashwave, bounciness, and shakiness.
- **TETR.IO+ & Custom Skins / SFX** — Supports `.ttc` configuration files, `.tpse` packs, custom `.png` block/ghost skins (including Connected Skins), and custom SFX from `.tpse`, `.zip`, folders, or `.mp3`/`.ogg`/`.wav` files.
- **Custom Background & BGM** — Replace TETR.IO's regular backgrounds and in-game music, with Master Volume, Stereo Width, and BGM/SFX controls.
- **Live Clip Preview** — Preview a 3-second clip directly in the Customize tab to test visual and audio changes before rendering.
- **Round Score Screen** — Optional TETR.IO between-round score screen for multiplayer replays with **Win By** support and **Split Round Clips**.
- **Replay Lookup** — Import local `.ttr`/`.ttrm` files, fetch by replay ID, or search by player username.
- **Countdown** — Includes an optional 3-2-1 countdown before gameplay begins.
- **Offline Rendering** — TETR.IO resources are downloaded and cached during initial setup, allowing subsequent renders to work offline.
- **Auto Update Check** — Automatically checks GitHub Releases for new versions.

---

## **Requirements**

- **Electron 43** — Provides the Chromium and Node.js runtime (bundled in release packages).
- **FFmpeg** — Handles video encoding and output (bundled in Linux AppImage / required in PATH or bundled for Windows).
- **Python 3** — Only required when running build/packaging scripts from source.
- **Internet connection** — Required during the initial setup to download and cache TETR.IO resources.

---

## **Installation**

### **Windows**

1. Download the latest Windows ZIP package from [Releases](https://github.com/Airyudayo/Trdr/releases).
2. Extract the downloaded archive.
3. Run `Trdr.exe`.

### Linux

1. Download the latest `.AppImage` package from [Releases](https://github.com/Airyudayo/Trdr/releases).
2. Make the AppImage executable:

   ```bash
   chmod +x Trdr-*.AppImage
   ```

3. Run the application:

   ```bash
   ./Trdr-*.AppImage
   ```

---

## **Usage**

1. Launch Trdr.
2. Complete the initial setup to download and cache the required TETR.IO resources.
3. Import a `.ttr` or `.ttrm` replay file.
4. Configure the rendering options.
5. Start rendering and wait for the MP4 output.

---

## **Rendering Options**

| Option | Description |
|---|---|
| Resolution | 1920×1080, 1280×720, or 2560×1440 |
| Frame Rate | 30 or 60 FPS |
| Graphics Quality | Ultra, High, Medium, Low, or Minimal |
| Round Selection | Render all rounds or select specific rounds |
| Background Opacity | Adjust background visibility (0–100%) |
| Board Opacity | Adjust board visibility (0–100%) |
| Custom Skin / TETR.IO+ | Load `.ttc` configs, `.tpse` packs, custom `.png` block/ghost skins, Connected Skins, and custom SFX (`.tpse`, `.zip`, folder, `.mp3`/`.ogg`/`.wav`) |
| Custom Background & BGM | Replace regular TETR.IO backgrounds and in-game music |
| Audio Controls | Master Volume, Stereo Width, BGM Volume, and SFX Volume |
| Round Score Screen | Enable TETR.IO's between-round score screen and `Win By` (multiplayer) |
| Split Round Clips | Export each round as a separate video file (multiplayer) |
| Countdown | Enable or disable the 3-2-1 countdown |

---

## **Resource Caching**

Trdr downloads the required TETR.IO web resources during the initial setup and stores them locally.

These resources are cached for subsequent use, meaning an internet connection is not required for normal rendering after the initial setup, provided the cached resources remain available.

TETR.IO resources are not bundled with the project.

---
## AI Usage & Contributions

AI-assisted tools are part of the development workflow of Trdr, particularly in researching and recreating behaviors from TETR.IO's original client.

They are used to help analyze existing implementations and reproduce parts of the original rendering and audio systems. This contributes to a significant portion of the replication work.

The project maintainer oversees how these components are implemented and brought together, handles additional modifications and bug fixes, improves performance, and tests the results to ensure they work as expected. The development also involves introducing new functionality and improvements beyond what the original replay system provides.

All AI-assisted output is subject to review and further development before being incorporated into the project. AI involvement is acknowledged as part of the development process, while project ownership, technical decisions, and maintenance remain with the project maintainer.

---

## **Credits**

- Inspired by [ttrm2mp4](https://github.com/bulletpikachu/ttrm2mp4).
- TETR.IO for its original rendering and audio engines.

---

## **Disclaimer**

Trdr is an independent community project and is not affiliated with or endorsed by TETR.IO or its developers.

TETR.IO is a trademark of its respective owner.
