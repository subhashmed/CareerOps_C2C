# Parakeet — Roadmap (Agile)

Real-time on-screen mock-interview coach: overlay listens to your rehearsal, transcribes it live, and streams AI coaching/answers to help you prepare *before* a real interview. Not for use during a live, proctored, or graded session.

## Confirmed decisions (Sprint 0)

| Decision | Choice |
|---|---|
| Use case | Mock interview practice / rehearsal |
| STT | Local `whisper.cpp` (offline, free) |
| LLM host | NVIDIA NIM primary, OpenRouter fallback — open-source models only |
| Answer brain | Existing `deepagents`/LangGraph template, served locally via `langgraph dev` |
| Frontend | Electron — transparent, always-on-top, frameless overlay |

## Architecture

```
Mic audio ─▶ whisper.cpp (local) ─▶ transcript ─▶ LangGraph server (deep_agent)
                                                        │  NVIDIA NIM → fallback OpenRouter
                                                        ▼
                                              streamed coaching answer
                                                        │
                                                        ▼
                                     Electron overlay (transparent, always-on-top)
```

Two processes running locally: the Python backend (`uv run langgraph dev`) and the Electron app (`npm start`). They talk over local HTTP/streaming.

## Epics

- **A — Overlay Shell**: transparent/frameless/always-on-top window, global hotkey, click-through, opacity, screen-share exclusion.
- **B — Audio Capture**: mic input now; optional loopback ("practice partner" audio) later.
- **C — Speech-to-Text**: local whisper.cpp, streaming transcript into the overlay.
- **D — Coaching Brain**: deep-agent backend, NIM+OpenRouter fallback, resume/job-description-aware system prompt.
- **E — Pipeline Integration**: glue audio → STT → LLM → overlay; latency budget under ~2s.
- **F — Polish & Packaging**: config UI for keys/resume, session history/review, installer.

## Sprints

Status key: **Code complete** = written and syntax/logic-verified in a sandbox with no display, audio, or model API access. **Live-verified** = actually run and confirmed on real hardware. Everything below is code complete; nothing is live-verified yet — that's the next step, on your machine.

**Sprint 0 — Scaffolding** — *code complete*
Roadmap, backend model config (NIM+OpenRouter fallback), Electron shell (window+hotkey), mic capture proof-of-concept.
DoD: `npm start` opens a transparent always-on-top window; console shows live mic levels; `uv run langgraph dev` boots the agent locally.

**Sprint 1 — Live transcript** — *code complete*
whisper.cpp streaming wired; ANSI/control-code stripping and line dedup added so the overlay shows a clean, growing transcript instead of raw terminal noise.
DoD: speaking into the mic produces visible, reasonably accurate text in the overlay within ~1-2s. *(Needs a real mic + compiled whisper.cpp to verify.)*

**Sprint 2 — Live coaching answers** — *code complete*
Transcript → deep-agent → streamed answer wired; a latency badge in the UI tracks time-to-first-token and total time against the 2s budget, logged to the console.
DoD: a spoken practice question produces a streamed answer in the overlay; latency logged. *(Needs the backend running with a real model key — the LangGraph SDK stream-chunk parsing in `client.js` is a best-effort first pass; verify the shape once you have real output.)*

**Sprint 3 — Personalization** — *code complete*
Setup panel (resume + job description), persisted to a local config file, prepended once to a new agent thread so answers stay tailored.
DoD: filling in resume/JD changes the content of suggested answers.

**Sprint 4 — UX polish** — *code complete*
Click-through mode, opacity slider, screen-share exclusion (`setContentProtection`), window position/size persistence, whisper/backend settings moved into the UI (config file, `.env` as fallback).
DoD: overlay confirmed invisible in a Zoom/Meet screen share test; opacity/position persist across restarts. *(Screen-share exclusion behavior needs a real screen-share test — it's a best-effort OS API call, unverified per-OS-version.)*

**Sprint 5 — Packaging** — *code complete*
`electron-builder` config added (`npm run dist` → `.dmg`/`.zip` on macOS). Unsigned — Gatekeeper needs a right-click-Open the first time.
DoD: a double-clickable `.app` runs without a terminal. *(Not run in this sandbox — no code signing identity or GUI to test the packaged app.)*

**Sprint 6 — Hardening & test pass** — *code complete, partially verified*
Fixed a pre-existing bug where `tests/unit_tests/test_configuration.py` imported a `graph` symbol that didn't exist in `graph.py` (added an alias). Added `tests/unit_tests/test_model_fallback.py` covering the NIM/OpenRouter fallback chain construction, and `overlay/scripts/verify-agent.js` for manual latency/fallback checks against a running backend.
DoD: fallback verified with a broken NIM key; latency numbers documented; `make test` green. *(This sandbox has no network access to install `deepagents` — it requires Python ≥3.11, which isn't installable here — so the new pytest file is syntax-checked but not executed. Run `make test` yourself to confirm; report back anything that fails.)*

## Testing strategy ("test all the way around")

- **Backend**: `make test` (unit), `make integration-tests` (hits real NIM/OpenRouter — needs keys).
- **STT accuracy**: fixed 10-sentence script read aloud each sprint, transcript diffed against ground truth.
- **Latency**: stopwatch from end-of-speech to first-token and to full-answer, logged per sprint, budget <2s.
- **Overlay behavior**: manual checklist — always-on-top holds over fullscreen apps, hotkey show/hide, invisible under screen share, click-through toggle.
- **Fallback**: revoke NIM key temporarily, confirm OpenRouter picks up with no user-visible failure.

## Risks

- Local whisper.cpp latency on CPU may miss the <2s budget — mitigate with a smaller model (`base.en`/`small.en`) and Metal acceleration on Apple Silicon.
- NIM/OpenRouter free-tier rate limits could throttle rehearsal sessions — fallback chain plus a dev-mode mock model.
- macOS screen-capture-exclusion APIs shift between OS versions — needs manual verification per macOS release.
