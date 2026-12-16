import copy
import json
import re
import traceback
import uuid
from datetime import datetime, timezone
from typing import Any, Generator
from urllib.parse import urlparse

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
from utils.make_serializable import make_serializable

_encoder = EventEncoder()
_FALLBACK_INTERRUPT_IDS: dict[str, str] = {}

PIPELINE_NODES = [
    ("query_classifier", "Understanding your question"),
    ("researcher", "Searching sources"),
    ("source_critic", "Checking source quality"),
    ("evidence_extractor", "Extracting evidence"),
    ("conflicts_analyst", "Looking for conflicts"),
    ("report_writer", "Writing the report"),
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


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


def _initial_pipeline(status: str = "pending") -> list[dict[str, Any]]:
    return [
        {
            "id": nid,
            "label": label,
            "status": status,
            "startedAt": None,
            "endedAt": None,
            "summary": None,
        }
        for nid, label in PIPELINE_NODES
    ]


def _initial_ui_state() -> dict[str, Any]:
    return {
        "route": "",
        "pipeline": _initial_pipeline("pending"),
        "sources": [],
        "evidenceCount": 0,
        "conflicts": [],
        "missingInfo": [],
        "degraded": False,
        "extractionFailed": False,
        "conflictAnalysisFailed": False,
        "retries": 0,
        "cached": False,
        "cachedAt": None,
        "terminationReason": "",
        "degradedReasons": [],
        "findings": "",
    }


def _domain_of(url: str) -> str:
    try:
        return urlparse(url).netloc or ""
    except Exception:
        return ""


def map_sources(
    search_results: list[dict[str, Any]],
    raw_search_results: list[dict[str, Any]],
    source_verdicts: dict[str, str],
) -> list[dict[str, Any]]:
    kept_urls: set[str] = set()
    out: list[dict[str, Any]] = []

    for r in search_results or []:
        if not isinstance(r, dict):
            continue
        url = str(r.get("url", ""))
        if url:
            kept_urls.add(url)
        out.append({
            "n": len(out) + 1,
            "url": url,
            "title": str(r.get("title", ""))[:300],
            "domain": _domain_of(url),
            "verdict": "kept",
            "reason": str(source_verdicts.get(url, ""))[:300],
        })

    for r in raw_search_results or []:
        if not isinstance(r, dict):
            continue
        url = str(r.get("url", ""))
        if url and url in kept_urls:
            continue
        out.append({
            "n": len(out) + 1,
            "url": url,
            "title": str(r.get("title", ""))[:300],
            "domain": _domain_of(url),
            "verdict": "discarded",
            "reason": str(source_verdicts.get(url, ""))[:300],
        })

    return out


def map_conflicts_analysis(raw: Any) -> tuple[list[dict[str, Any]], list[str], bool]:
    if raw is None or raw == "" or raw == []:
        return [], [], False

    parsed: Any = raw
    if isinstance(raw, str):
        try:
            parsed = json.loads(raw)
        except Exception:
            return [], [], True

    if not isinstance(parsed, dict):
        return [], [], True

    raw_conflicts = parsed.get("conflicts", [])
    raw_missing = parsed.get("missing_information", [])
    if not isinstance(raw_conflicts, list) or not isinstance(raw_missing, list):
        return [], [], True

    conflicts = [c for c in raw_conflicts if isinstance(c, dict)]
    missing_info = [str(m)[:300] for m in raw_missing if str(m).strip()]
    return conflicts, missing_info, False


def _infer_route(values: dict[str, Any]) -> str:
    if values.get("requires_external_research"):
        return "research"
    if values.get("knowledge_source") == "internal_knowledge":
        if values.get("knowledge_content"):
            return "direct"
        return "conversational"
    return ""


def build_ui_state_from_values(
    values: dict[str, Any],
    pipeline: list[dict[str, Any]],
    cached: bool = False,
    cached_at: str | None = None,
) -> dict[str, Any]:
    search_results = values.get("search_results") or []
    raw_search_results = values.get("raw_search_results") or []
    source_verdicts = values.get("source_verdicts") or {}
    evidence_extracted = values.get("evidence_extracted") or []
    conflicts, missing_info, unknown_conflict_shape = map_conflicts_analysis(values.get("conflicts_analysis"))
    degraded = bool(values.get("degraded", False)) or unknown_conflict_shape
    degraded_reasons = list(values.get("degraded_reasons") or [])
    if unknown_conflict_shape and "Conflict analysis output had an unexpected shape." not in degraded_reasons:
        degraded_reasons.append("Conflict analysis output had an unexpected shape.")

    return {
        "route": _infer_route(values),
        "pipeline": copy.deepcopy(pipeline),
        "sources": map_sources(search_results, raw_search_results, source_verdicts),
        "evidenceCount": len(evidence_extracted) if isinstance(evidence_extracted, list) else 0,
        "conflicts": conflicts,
        "missingInfo": missing_info,
        "degraded": degraded,
        "extractionFailed": bool(values.get("extraction_failed", False)),
        "conflictAnalysisFailed": bool(values.get("conflict_analysis_failed", False)),
        "retries": len(values.get("retry_history") or []),
        "cached": cached,
        "cachedAt": cached_at,
        "terminationReason": str(values.get("termination_reason") or ""),
        "degradedReasons": degraded_reasons,
        "findings": str(values.get("findings") or ""),
    }


def compute_json_patch(old: dict[str, Any], new: dict[str, Any], prefix: str = "") -> list[dict[str, Any]]:
    ops: list[dict[str, Any]] = []
    for key in set(old.keys()) | set(new.keys()):
        path = f"{prefix}/{key}"
        if key not in new:
            ops.append({"op": "remove", "path": path})
        elif key not in old:
            ops.append({"op": "add", "path": path, "value": new[key]})
        elif old[key] != new[key]:
            if isinstance(old[key], dict) and isinstance(new[key], dict):
                ops.extend(compute_json_patch(old[key], new[key], path))
            else:
                ops.append({"op": "replace", "path": path, "value": new[key]})
    return ops


def _update_pipeline_step(
    pipeline: list[dict[str, Any]],
    node_name: str,
    status: str,
    summary: str | None = None,
) -> None:
    now = _now_iso()
    for step in pipeline:
        if step["id"] == node_name:
            if status == "running" and step["startedAt"] is None:
                step["startedAt"] = now
            if status in {"done", "failed", "skipped"}:
                if step["startedAt"] is None:
                    step["startedAt"] = now
                step["endedAt"] = now
            if summary is not None:
                step["summary"] = summary[:300]
            step["status"] = status
            return


def _serialize_agui_messages(raw_messages: list[Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    for idx, msg in enumerate(raw_messages or []):
        if isinstance(msg, dict):
            role = msg.get("role") or ("user" if msg.get("type") == "HumanMessage" else "assistant")
            content = msg.get("content", "")
            mid = msg.get("id") or f"m-{idx}"
        else:
            cls_name = msg.__class__.__name__
            role = "user" if "Human" in cls_name else "assistant"
            content = extract_text(msg)
            mid = getattr(msg, "id", None) or f"m-{idx}"
        out.append({"id": str(mid), "role": role, "content": str(content)})
    return out


def get_pending_interrupt_ids(state_snapshot: Any) -> list[str]:
    if not state_snapshot or not getattr(state_snapshot, "next", None):
        return []
    ids: list[str] = []
    for task in getattr(state_snapshot, "tasks", None) or []:
        for intr in getattr(task, "interrupts", None) or []:
            intr_id = getattr(intr, "id", None)
            if intr_id:
                ids.append(str(intr_id))
    return ids


def agui_error_stream(thread_id: str, run_id: str, code: str, message: str) -> Generator[str, None, None]:
    yield encode_event(RunStartedEvent(thread_id=thread_id, run_id=run_id))
    yield encode_event(RunErrorEvent(message=message, code=code))


def agui_cached_stream(thread_id: str, run_id: str, cached: dict[str, Any]) -> Generator[str, None, None]:
    payload = cached["payload"]
    created_at = cached["created_at"]
    cached_at_str = created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at)
    response_text = str(payload.get("response") or "")
    values = {
        "findings": response_text,
        "requires_external_research": payload.get("requires_external_research"),
        "knowledge_source": payload.get("knowledge_source"),
        "knowledge_content": payload.get("knowledge_content", ""),
        "search_results": payload.get("search_results", []),
        "raw_search_results": payload.get("raw_search_results", []),
        "source_verdicts": payload.get("source_verdicts", {}),
        "evidence_extracted": payload.get("evidence_extracted", []),
        "conflicts_analysis": payload.get("conflicts_analysis", []),
        "degraded": False,
        "extraction_failed": False,
        "conflict_analysis_failed": False,
        "termination_reason": "",
        "retry_history": [],
    }
    ui_state = build_ui_state_from_values(values, _initial_pipeline("skipped"), cached=True, cached_at=cached_at_str)
    msg_id = f"msg-{run_id}"
    yield encode_event(RunStartedEvent(thread_id=thread_id, run_id=run_id))
    yield encode_event(StateSnapshotEvent(snapshot=ui_state))
    if response_text:
        yield encode_event(TextMessageStartEvent(message_id=msg_id, role="assistant"))
        yield encode_event(TextMessageContentEvent(message_id=msg_id, delta=response_text))
        yield encode_event(TextMessageEndEvent(message_id=msg_id))
    yield encode_event(
        RunFinishedEvent(
            thread_id=thread_id,
            run_id=run_id,
            outcome=RunFinishedSuccessOutcome(type="success"),
        )
    )


def build_cache_payload_from_values(values: dict[str, Any]) -> dict[str, Any]:
    return {
        "response": values.get("findings", ""),
        "requires_external_research": values.get("requires_external_research"),
        "knowledge_source": values.get("knowledge_source"),
        "knowledge_content": values.get("knowledge_content", ""),
        "termination_reason": values.get("termination_reason", ""),
        "search_results": make_serializable(values.get("search_results", [])),
        "raw_search_results": make_serializable(values.get("raw_search_results", [])),
        "source_verdicts": make_serializable(values.get("source_verdicts", {})),
        "evidence_extracted": make_serializable(values.get("evidence_extracted", [])),
        "conflicts_analysis": make_serializable(values.get("conflicts_analysis", [])),
        "degraded": bool(values.get("degraded", False)),
        "retry_history": make_serializable(values.get("retry_history", [])),
    }


def agui_run_stream(
    thread_id: str,
    run_id: str,
    query: str,
    command_resume: dict[str, Any] | None = None,
    on_final_values: Any = None,
) -> Generator[str, None, None]:
    config = {"configurable": {"thread_id": thread_id}}
    yield encode_event(RunStartedEvent(thread_id=thread_id, run_id=run_id))

    pipeline = _initial_pipeline("pending")
    ui_state = _initial_ui_state()
    yield encode_event(StateSnapshotEvent(snapshot=ui_state))

    try:
        if command_resume is not None:
            stream_input: Any = Command(resume=command_resume)
            existing = graph.get_state(config)
            acc_values: dict[str, Any] = dict(existing.values or {})
        else:
            existing = graph.get_state(config)
            if bool(existing.values):
                stream_input = _build_initial_state(query)
                stream_input["messages"] = [{"role": "user", "content": query}]
                acc_values = dict(stream_input)
            else:
                stream_input = _build_initial_state(query)
                acc_values = dict(stream_input)

        open_steps: list[str] = []
        message_id = f"msg-{run_id}"
        message_started = False
        message_ended = False
        streamed_parts: list[str] = []

        for mode, chunk in graph.stream(
            stream_input,
            config=config,
            stream_mode=["tasks", "updates", "messages", "custom"],
        ):
            if mode == "custom" and isinstance(chunk, dict) and "node" in chunk:
                p_node = str(chunk.get("node", "pipeline"))
                yield encode_event(
                    ActivitySnapshotEvent(
                        message_id=f"progress-{p_node}",
                        activity_type="lumen_progress",
                        content={
                            "node": p_node,
                            "label": str(chunk.get("label", "")),
                            "current": chunk.get("current"),
                            "total": chunk.get("total"),
                        },
                        replace=True,
                    )
                )
            elif mode == "messages" and isinstance(chunk, (tuple, list)) and len(chunk) == 2:
                msg_chunk, metadata = chunk
                node_name = metadata.get("langgraph_node") if isinstance(metadata, dict) else None
                if node_name == "report_writer" and not message_ended:
                    delta_txt = extract_text(msg_chunk)
                    if delta_txt:
                        if not message_started:
                            message_started = True
                            yield encode_event(TextMessageStartEvent(message_id=message_id, role="assistant"))
                        streamed_parts.append(delta_txt)
                        yield encode_event(TextMessageContentEvent(message_id=message_id, delta=delta_txt))
            elif mode == "tasks" and isinstance(chunk, dict):
                name = chunk.get("name", "")
                if name and not name.startswith("__"):
                    if "input" in chunk and "result" not in chunk:
                        open_steps.append(name)
                        _update_pipeline_step(pipeline, name, "running")
                        next_state = build_ui_state_from_values(acc_values, pipeline)
                        delta = compute_json_patch(ui_state, next_state)
                        if delta:
                            ui_state = next_state
                            yield encode_event(StateDeltaEvent(delta=delta))
                        yield encode_event(StepStartedEvent(step_name=name))
                    elif "result" in chunk or "interrupts" in chunk:
                        if name in open_steps:
                            open_steps.remove(name)
                        if name == "report_writer" and message_started and not message_ended:
                            message_ended = True
                            yield encode_event(TextMessageEndEvent(message_id=message_id))
                        yield encode_event(StepFinishedEvent(step_name=name))
            elif mode == "updates" and isinstance(chunk, dict):
                for node_name, node_delta in chunk.items():
                    if node_name.startswith("__") or not isinstance(node_delta, dict):
                        continue
                    for k, v in node_delta.items():
                        if k != "messages":
                            acc_values[k] = v
                    if node_name == "query_classifier" and node_delta.get("findings") and not message_started:
                        fast_reply = str(node_delta["findings"])
                        message_started = True
                        yield encode_event(TextMessageStartEvent(message_id=message_id, role="assistant"))
                        for i in range(0, len(fast_reply), 64):
                            part = fast_reply[i:i + 64]
                            streamed_parts.append(part)
                            yield encode_event(TextMessageContentEvent(message_id=message_id, delta=part))
                        message_ended = True
                        yield encode_event(TextMessageEndEvent(message_id=message_id))
                    step_status = "done"
                    if node_name == "evidence_extractor" and node_delta.get("extraction_failed"):
                        step_status = "failed"
                    elif node_name == "conflicts_analyst" and node_delta.get("conflict_analysis_failed"):
                        step_status = "failed"
                    _update_pipeline_step(pipeline, node_name, step_status)
                    next_state = build_ui_state_from_values(acc_values, pipeline)
                    delta = compute_json_patch(ui_state, next_state)
                    if delta:
                        ui_state = next_state
                        yield encode_event(StateDeltaEvent(delta=delta))

        if message_started and not message_ended:
            message_ended = True
            yield encode_event(TextMessageEndEvent(message_id=message_id))

        for stray in reversed(open_steps):
            yield encode_event(StepFinishedEvent(step_name=stray))

        final_state = graph.get_state(config)
        final_values = dict(final_state.values or acc_values)
        for step in pipeline:
            if step["status"] == "pending":
                step["status"] = "skipped"
        final_ui = build_ui_state_from_values(final_values, pipeline)

        pending_interrupts: list[Interrupt] = []
        if final_state.next and final_state.tasks:
            for task in final_state.tasks:
                for intr in getattr(task, "interrupts", None) or []:
                    val = getattr(intr, "value", None) or {}
                    intr_id = str(getattr(intr, "id", None) or _FALLBACK_INTERRUPT_IDS.setdefault(thread_id, str(uuid.uuid4())))
                    pending_interrupts.append(
                        Interrupt(
                            id=intr_id,
                            reason="input_required",
                            message=str(val.get("message") or "Human approval required."),
                            response_schema={
                                "type": "object",
                                "properties": {
                                    "action": {"type": "string", "enum": ["approve", "edit", "reject"]},
                                    "editedQuery": {"type": "string", "maxLength": 2000},
                                },
                                "required": ["action"],
                            },
                            metadata={
                                "query": str(val.get("query") or final_values.get("query") or ""),
                                "classifierReason": str(val.get("classifier_reason") or final_values.get("classifier_reason") or ""),
                            },
                        )
                    )

        if pending_interrupts:
            yield encode_event(StateSnapshotEvent(snapshot=final_ui))
            yield encode_event(MessagesSnapshotEvent(messages=_serialize_agui_messages(final_values.get("messages", []))))
            yield encode_event(
                RunFinishedEvent(
                    thread_id=thread_id,
                    run_id=run_id,
                    outcome=RunFinishedInterruptOutcome(type="interrupt", interrupts=pending_interrupts),
                )
            )
            return

        _FALLBACK_INTERRUPT_IDS.pop(thread_id, None)
        if on_final_values is not None:
            try:
                on_final_values(final_values)
            except Exception as ex:
                print("on_final_values hook failed:", ex)
        final_findings = str(final_values.get("findings") or "")
        if final_findings and not message_started:
            yield encode_event(TextMessageStartEvent(message_id=message_id, role="assistant"))
            for i in range(0, len(final_findings), 256):
                yield encode_event(TextMessageContentEvent(message_id=message_id, delta=final_findings[i:i + 256]))
            yield encode_event(TextMessageEndEvent(message_id=message_id))

        yield encode_event(StateSnapshotEvent(snapshot=final_ui))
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
