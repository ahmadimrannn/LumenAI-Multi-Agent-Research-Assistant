import json
import re
import traceback
import uuid
from datetime import datetime, timezone
from typing import Any, Generator

from ag_ui.core import (
    ActivitySnapshotEvent,
    Interrupt,
    MessagesSnapshotEvent,
    RunAgentInput,
    RunErrorEvent,
    RunFinishedEvent,
    RunFinishedInterruptOutcome,
    RunFinishedSuccessOutcome,
    RunStartedEvent,
    StateDeltaEvent,
    StateSnapshotEvent,
    StepFinishedEvent,
    StepStartedEvent,
    TextMessageContentEvent,
    TextMessageEndEvent,
    TextMessageStartEvent,
)
from ag_ui.encoder import EventEncoder
from langgraph.types import Command

from executor import _build_initial_state, graph
from utils.extract_text import extract_text

_encoder = EventEncoder()


def encode_event(event: Any) -> str:
    return _encoder.encode(event)


def extract_last_user_query(input_data: RunAgentInput) -> str:
    for msg in reversed(input_data.messages or []):
        role = getattr(msg, "role", None)
        if role == "user":
            content = getattr(msg, "content", "")
            if isinstance(content, str):
                return content.strip()
            if isinstance(content, list):
                parts = []
                for part in content:
                    t = getattr(part, "text", None)
                    if isinstance(t, str):
                        parts.append(t)
                return "".join(parts).strip()
    return ""


def agui_error_stream(thread_id: str, run_id: str, code: str, message: str) -> Generator[str, None, None]:
    yield encode_event(RunStartedEvent(thread_id=thread_id, run_id=run_id))
    yield encode_event(RunErrorEvent(message=message, code=code))


def agui_run_stream(
    thread_id: str,
    run_id: str,
    query: str,
    command_resume: dict[str, Any] | None = None,
) -> Generator[str, None, None]:
    config = {"configurable": {"thread_id": thread_id}}
    yield encode_event(RunStartedEvent(thread_id=thread_id, run_id=run_id))

    try:
        if command_resume is not None:
            stream_input: Any = Command(resume=command_resume)
        else:
            existing = graph.get_state(config)
            if bool(existing.values):
                stream_input = _build_initial_state(query)
                stream_input["messages"] = [{"role": "user", "content": query}]
            else:
                stream_input = _build_initial_state(query)

        for _event in graph.stream(stream_input, config=config, stream_mode="updates"):
            pass

        yield encode_event(
            RunFinishedEvent(
                thread_id=thread_id,
                run_id=run_id,
                outcome=RunFinishedSuccessOutcome(type="success"),
            )
        )
    except Exception:
        error_id = uuid.uuid4().hex[:8]
        tb = traceback.format_exc()
        print(f"AG-UI STREAM ERROR [thread_id={thread_id}, run_id={run_id}, error_id={error_id}]:\n{tb}")
        yield encode_event(
            RunErrorEvent(
                message=f"Something went wrong. Please try again. (Reference: {error_id})",
                code="internal_error",
            )
        )
