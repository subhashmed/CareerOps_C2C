# Parakeet — Mock Interview Overlay

Real-time on-screen mock-interview coach: a transparent Electron overlay listens to a rehearsal, transcribes it locally with whisper.cpp, and streams coaching answers from a LangGraph deep agent. For practice/rehearsal use only — see `ROADMAP.md` for scope, architecture, and sprint plan.

Two pieces:

- **`src/deep_agent/`** — the coaching brain (this template), served locally via `langgraph dev`. Model calls go to NVIDIA NIM first, falling back to OpenRouter (open-source models).
- **`overlay/`** — the Electron overlay app. See `overlay/README.md` to install whisper.cpp and run it.

## What this backend gives you

- A deployable deep agent graph at `src/deep_agent/graph.py`, prompted as a mock-interview coach.
- Two predefined sub-agents (`researcher`, `critic`).
- Human-in-the-loop interrupts on `execute` and `write_file`.
- A `uv`-managed local workflow with a small `Makefile` wrapper and starter tests.

## Prerequisites

- An NVIDIA NIM API key (build.nvidia.com) and/or an OpenRouter API key — see `.env.example`.
- A [LangSmith](https://smith.langchain.com/) account (Plus plan or higher) to deploy (optional for local dev).

## Quickstart

1. Sync the project and configure environment:

```bash
uv sync
cp .env.example .env
```

2. Start the dev server:

```bash
uv run langgraph dev
```

3. Deploy to LangSmith:

```bash
uv run langgraph deploy
```

See the [CLI docs](https://docs.langchain.com/langsmith/cli#deploy) for deploy options.

To set up CI instead, push this repo to GitHub and configure your deployment through the LangSmith UI.

## Tests and lint

```bash
make test
make integration-tests
make lint
make format
```

Integration tests are skipped unless a model API key is set.

## Run the full app

1. Backend: `uv sync && cp .env.example .env` (set API keys) `&& uv run langgraph dev`
2. Overlay: `cd overlay && npm install && cp .env.example .env` (set whisper.cpp paths) `&& npm start`

Full instructions: `overlay/README.md`. Plan and progress: `ROADMAP.md`.

## Reference docs

- Deep Agents overview: https://docs.langchain.com/oss/python/deepagents/overview
- Deep Agents quickstart: https://docs.langchain.com/oss/python/deepagents/quickstart
- LangSmith CLI: https://docs.langchain.com/langsmith/cli
