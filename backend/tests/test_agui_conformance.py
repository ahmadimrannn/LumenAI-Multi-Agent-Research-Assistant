import json
import os
import sys
import uuid
from datetime import datetime, timezone
from unittest.mock import MagicMock, patch

import pytest
from ag_ui.core import (
    Event,
    MessagesSnapshotEvent,
    RunErrorEvent,
    RunFinishedEvent,
    RunStartedEvent,
    StateSnapshotEvent,
    StepFinishedEvent,
    StepStartedEvent,
    TextMessageEndEvent,
    TextMessageStartEvent,
)
from pydantic import TypeAdapter

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from agui_stream import agui_cached_stream, agui_error_stream, agui_run_stream  # noqa: E402

_EVENT_ADAPTER = TypeAdapter(Event)


def _parse_frames(frames: list[str]) -> list[Event]:
    events: list[Event] = []
    for frame in frames:
        for line in frame.splitlines():
            if line.startswith("data:"):
                payload = line[5:].strip()
                if payload:
                    events.append(_EVENT_ADAPTER.validate_python(json.loads(payload)))
    return events


def assert_agui_conformance(frames: list[str], expect_interrupt: bool = False) -> list[Event]:
    events = _parse_frames(frames)
    assert len(events) >= 2
    assert isinstance(events[0], RunStartedEvent)

    terminal = [e for e in events if isinstance(e, (RunFinishedEvent, RunErrorEvent))]
    assert len(terminal) == 1
    assert events[-1] is terminal[0]

    step_stack: list[str] = []
    for ev in events:
        if isinstance(ev, StepStartedEvent):
            step_stack.append(ev.step_name)
        elif isinstance(ev, StepFinishedEvent):
            assert ev.step_name in step_stack, f"STEP_FINISHED without STEP_STARTED: {ev.step_name}"
            step_stack.remove(ev.step_name)
    assert step_stack == [], f"Unclosed steps: {step_stack}"

    open_msgs: set[str] = set()
    for ev in events:
        if isinstance(ev, TextMessageStartEvent):
            assert ev.message_id not in open_msgs
            open_msgs.add(ev.message_id)
        elif isinstance(ev, TextMessageEndEvent):
            assert ev.message_id in open_msgs
            open_msgs.remove(ev.message_id)
    assert open_msgs == set(), f"Unclosed text messages: {open_msgs}"

    if expect_interrupt:
        fin = events[-1]
        assert isinstance(fin, RunFinishedEvent)
        assert fin.outcome is not None and fin.outcome.type == "interrupt"
        interrupts = fin.outcome.interrupts
        ids = [i.id for i in interrupts]
        assert len(ids) == len(set(ids)) and len(ids) >= 1
        snap_indices = [idx for idx, e in enumerate(events) if isinstance(e, StateSnapshotEvent)]
        msg_snap_indices = [idx for idx, e in enumerate(events) if isinstance(e, MessagesSnapshotEvent)]
        assert snap_indices and msg_snap_indices
        assert snap_indices[-1] < len(events) - 1
        assert msg_snap_indices[-1] < len(events) - 1

    return events


def test_conformance_cached_run():
    cached = {
        "created_at": datetime.now(timezone.utc),
        "payload": {
            "response": "Cached answer [1].",
            "requires_external_research": True,
            "knowledge_source": "external_research",
            "search_results": [{"url": "https://example.com", "title": "Example"}],
            "raw_search_results": [{"url": "https://example.com", "title": "Example"}],
        },
    }
    frames = list(agui_cached_stream(str(uuid.uuid4()), str(uuid.uuid4()), cached))
    events = assert_agui_conformance(frames)
    assert isinstance(events[-1], RunFinishedEvent)


def test_conformance_error_run():
    frames = list(agui_error_stream(str(uuid.uuid4()), str(uuid.uuid4()), "test_err", "Something failed"))
    events = assert_agui_conformance(frames)
    assert isinstance(events[-1], RunErrorEvent)


def test_conformance_success_run():
    tid = str(uuid.uuid4())
    rid = str(uuid.uuid4())
    frames = list(agui_run_stream(tid, rid, "hi"))
    events = assert_agui_conformance(frames)
    assert isinstance(events[-1], RunFinishedEvent)


def test_conformance_interrupt_run():
    tid = str(uuid.uuid4())
    rid = str(uuid.uuid4())
    frames = list(agui_run_stream(tid, rid, "Should I stop taking my heart medication?"))
    events = assert_agui_conformance(frames, expect_interrupt=True)
    assert isinstance(events[-1], RunFinishedEvent)
