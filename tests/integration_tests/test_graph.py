import os

import pytest

from deep_agent.graph import graph

pytestmark = pytest.mark.anyio

if not (
    os.getenv("NVIDIA_API_KEY")
    or os.getenv("OPENROUTER_API_KEY")
    or os.getenv("DEEP_AGENT_MODEL")
):
    pytest.skip(
        "Set NVIDIA_API_KEY, OPENROUTER_API_KEY, or DEEP_AGENT_MODEL to run "
        "integration tests.",
        allow_module_level=True,
    )


async def test_deep_agent_smoke() -> None:
    result = await graph.ainvoke(
        {
            "messages": [
                {
                    "role": "user",
                    "content": "Say hello in one sentence.",
                }
            ]
        }
    )
    assert result is not None
    assert result.get("messages")
