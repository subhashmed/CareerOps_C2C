# Parakeet Overlay (Electron)

Transparent, always-on-top overlay for mock-interview rehearsal. See `../ROADMAP.md` for the full plan.

## 1. Install

```bash
cd overlay
npm install
cp .env.example .env
```

## 2. Build whisper.cpp's `stream` tool (local STT)

The overlay shells out to whisper.cpp's real-time `stream` example, which does its own mic capture and prints a rolling transcript to stdout.

```bash
brew install sdl2
git clone https://github.com/ggml-org/whisper.cpp.git
cd whisper.cpp
sh ./models/download-ggml-model.sh base.en   # ~140MB, good latency/accuracy tradeoff
cmake -B build -DWHISPER_SDL2=ON
cmake --build build -j --config Release
find build -name stream   # locate the compiled binary
```

Edit `overlay/.env` and set:

```
WHISPER_STREAM_BIN=/absolute/path/to/whisper.cpp/build/bin/stream
WHISPER_MODEL_PATH=/absolute/path/to/whisper.cpp/models/ggml-base.en.bin
```

On Apple Silicon, whisper.cpp uses Metal acceleration automatically — no extra flags needed.

## 3. Start the deep-agent backend (separate terminal, repo root)

```bash
uv sync
cp .env.example .env   # set NVIDIA_API_KEY and/or OPENROUTER_API_KEY
uv run langgraph dev
```

Confirm `DEEP_AGENT_SERVER_URL` in `overlay/.env` matches the URL it prints (default `http://127.0.0.1:2024`).

## 4. Run the overlay

```bash
cd overlay
npm start
```

- **Show/hide**: `Cmd/Ctrl+Shift+Space`
- **Click-through toggle**: `Cmd/Ctrl+Shift+X`
- **Start listening**: begins whisper.cpp streaming transcription
- **Get coaching**: sends the current transcript to the deep-agent backend and streams back a coaching answer

## First-run checklist (Sprints 0-6 Definition of Done)

- [ ] `npm start` opens a transparent, always-on-top panel near the top-left of the screen
- [ ] macOS prompts for microphone permission; the mic meter bar moves when you speak
- [ ] `Cmd/Ctrl+Shift+Space` hides/shows the panel from any app; `Cmd/Ctrl+Shift+X` toggles click-through
- [ ] With `WHISPER_STREAM_BIN`/`WHISPER_MODEL_PATH` set (in `.env` or Advanced settings), "Start listening" populates the transcript box within a couple seconds of speaking, as clean text (not raw terminal output)
- [ ] With the backend running and API keys set, "Get coaching" streams a response into the Coach box, and the latency badge shows time-to-first-token/total time
- [ ] Filling in "Setup: resume & target role" and saving, then asking a question, produces an answer that reflects that context
- [ ] The opacity slider actually fades the window; dragging/resizing the window and restarting the app keeps the new position/size
- [ ] Share your screen (Zoom/Meet) and confirm the overlay is NOT visible in the shared view
- [ ] `node scripts/verify-agent.js` (from `overlay/`, backend running) prints a streamed answer and latency numbers
- [ ] `npm run dist` produces a `.app`/`.dmg` in `overlay/dist/` that opens after a right-click → Open

## Packaging a standalone app (Sprint 5)

```bash
npm run dist
```

Builds an unsigned `.app`/`.dmg` (macOS), `.exe` (Windows via NSIS), or `.AppImage` (Linux) into `overlay/dist/`. It's unsigned, so macOS Gatekeeper will block a normal double-click the first time — right-click the app and choose "Open" once to allow it. Code signing/notarization is out of scope for personal use; add an Apple Developer ID + `electron-builder` signing config later if you want to distribute it beyond your own machine.

## Known rough edges (tracked in ROADMAP.md)

- `client.js`'s parsing of LangGraph SDK stream chunks is a best-effort first pass — log the raw chunk once and adjust if the shape differs (Sprint 2).
- whisper.cpp's `stream` example prints a rolling window rather than clean diffs; transcript display currently just replaces the box each update — cleaning this up is a Sprint 1 follow-up.
- Screen-share exclusion (`setContentProtection`) is unverified per-OS-version — test in a real Zoom/Meet share before relying on it (Sprint 4).
