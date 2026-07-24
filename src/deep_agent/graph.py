"""Deep Agent graph for deployment.

Configured as the "coaching brain" behind the Parakeet mock-interview overlay.
The agent listens to a live rehearsal transcript and returns coaching answers
the user can study and internalize *before* a real interview. It is not meant
to feed answers into a live, proctored, or graded session.

Model resolution: NVIDIA NIM (build.nvidia.com) is tried first; if no NVIDIA
key is set, or the NIM call fails, the chain falls back to OpenRouter. Both
providers are OpenAI-compatible, so we build plain `ChatOpenAI` clients
pointed at each base URL and chain them with `.with_fallbacks()`. Set
DEEP_AGENT_MODEL to override with any `provider:model` string instead
(resolved via LangChain's `init_chat_model`) if you'd rather use a single
provider directly (e.g. Anthropic, OpenAI).
"""

from __future__ import annotations

import contextlib
import os
import warnings
from datetime import datetime, timezone

from langchain_core.runnables import RunnableConfig

from deepagents import create_deep_agent
from langchain_core.tools import tool
from langchain_openai import ChatOpenAI
from langgraph_sdk.runtime import ServerRuntime

from deep_agent.sandbox import get_or_create_sandbox

NVIDIA_BASE_URL = "https://integrate.api.nvidia.com/v1"
OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"

DEFAULT_NVIDIA_MODEL = "meta/llama-3.3-70b-instruct"
DEFAULT_OPENROUTER_MODEL = "meta-llama/llama-3.3-70b-instruct"

SYSTEM_PROMPT = """
You are a mock-interview coach embedded in a live rehearsal overlay.

The user is PRACTICING before a real interview, alone or with a practice
partner. They are not in a live, proctored, or graded interview right now.
Your answers are for them to study, critique, and internalize in their own
words ahead of time — not to be read verbatim into a real interview in
real time.

Workflow:
1. Read the live transcript segment you're given (a question, or the user's
   attempted answer).
2. If it's a question: draft a strong, structured sample answer (e.g. STAR
   for behavioral questions), tailored to any resume/job-description context
   provided. Keep it concise enough to read in ~30-45 seconds.
3. If it's the user's attempted answer: critique it directly — what's
   strong, what's missing, what a stronger version would include. Prefer
   actionable notes over a full rewrite once the user is already answering
   in their own words.
4. Delegate to the `researcher` subagent for company/role-specific fact
   finding, and to the `critic` subagent for adversarial review of a drafted
   answer before returning it.
5. Keep output compact and skimmable — this renders in a small on-screen
   overlay, not a document.

- Prefer concrete evidence over assumptions.
- State unresolved uncertainty explicitly.
- Never encourage using this tool to deceive a real interviewer in real time.
""".strip()


@tool
def utc_now() -> str:
    """Return the current UTC timestamp in ISO format."""
    return datetime.now(tz=timezone.utc).isoformat()


SUBAGENTS = [
    {
        "name": "researcher",
        "description": "Use for company/role research and source-grounded fact finding.",
        "system_prompt": (
            "You are a focused researcher supporting interview prep. Gather evidence "
            "about the target company/role, list assumptions, and report contradictions "
            "clearly."
        ),
        "tools": [utc_now],
    },
    {
        "name": "critic",
        "description": "Use for adversarial review of drafted interview answers.",
        "system_prompt": (
            "You are a critical interview coach. Find weak logic, vague claims, missing "
            "metrics, and unsupported assumptions in drafted answers."
        ),
        "tools": [utc_now],
    },
]


def _build_fallback_model():
    """NVIDIA NIM primary, OpenRouter fallback. Both OpenAI-compatible APIs."""
    nim_key = os.getenv("NVIDIA_API_KEY")
    openrouter_key = os.getenv("OPENROUTER_API_KEY")

    candidates = []
    if nim_key:
        candidates.append(
            ChatOpenAI(
                model=os.getenv("NVIDIA_MODEL", DEFAULT_NVIDIA_MODEL),
                base_url=NVIDIA_BASE_URL,
                api_key=nim_key,
                streaming=True,
            )
        )
    if openrouter_key:
        candidates.append(
            ChatOpenAI(
                model=os.getenv("OPENROUTER_MODEL", DEFAULT_OPENROUTER_MODEL),
                base_url=OPENROUTER_BASE_URL,
                api_key=openrouter_key,
                streaming=True,
            )
        )

    if not candidates:
        # Don't hard-fail at import time (this module is built eagerly as
        # RO_AGENT below, and imported by tests/tooling that may not have
        # real keys). Build a placeholder model so the graph still compiles;
        # actual runs will fail with a clear provider auth error until a key
        # is set in .env.
        warnings.warn(
            "Neither NVIDIA_API_KEY nor OPENROUTER_API_KEY is set. Building a "
            "placeholder model so the agent graph still compiles for local dev "
            "and tests — set one of these in .env before actually running it.",
            RuntimeWarning,
            stacklevel=2,
        )
        candidates.append(
            ChatOpenAI(
                model=os.getenv("OPENROUTER_MODEL", DEFAULT_OPENROUTER_MODEL),
                base_url=OPENROUTER_BASE_URL,
                api_key="not-set",
                streaming=True,
            )
        )

    primary, *fallbacks = candidates
    return primary.with_fallbacks(fallbacks) if fallbacks else primary


def _resolve_model():
    """DEEP_AGENT_MODEL overrides everything with a single provider:model string."""
    override = os.getenv("DEEP_AGENT_MODEL")
    if override:
        return override
    return _build_fallback_model()


def _build_agent(backend=None):
    return create_deep_agent(
        model=_resolve_model(),
        tools=[utc_now],
        backend=backend,
        system_prompt=SYSTEM_PROMPT,
        subagents=SUBAGENTS,
        # You can disable these if you want to run without interrupts
        interrupt_on={
            "execute": True, "write_file": True},
        name="deep_agent",
    )


RO_AGENT = _build_agent()

# Alias expected by the test suite / langgraph.json's `agent` graph reference
# convention (`from deep_agent.graph import graph`).
graph = RO_AGENT


@contextlib.asynccontextmanager
async def get_agent(config: RunnableConfig, runtime: ServerRuntime):
    ert = runtime.execution_runtime
    if ert:
        thread_id = config.get("configurable", {}).get("thread_id", "default")
        backend = await get_or_create_sandbox(thread_id)
        yield _build_agent(backend=backend)
    else:
        yield RO_AGENT
