import os
import sys
import uuid
import json
import asyncio
import threading
from datetime import datetime, timezone
from typing import Optional, Callable, Generator, Any

from fastapi import FastAPI, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel

from ag_ui.core import RunAgentInput
from agui_stream import (
    _FALLBACK_INTERRUPT_IDS,
    agui_cached_stream,
    agui_error_stream,
    agui_run_stream,
    build_cache_payload_from_values,
    encode_event,
    extract_last_user_query,
    get_pending_interrupt_ids,
)
from executor import seed_thread_from_cache
from graph_builder import graph
from event_logger import log_event
from config.database_config import checkpointer, pool
from auth import get_verified_user_id
from database import (
    user_scoped_connection,
    assert_thread_access,
    assert_thread_owned,
    ensure_session_row,
)
from rate_limit import (
    QuotaExceeded,
    consume_quota,
    get_usage,
    next_reset,
    usage_headers,
    QuotaTicket,
)
from cache import (
    get_cached,
    put_cached,
    is_cacheable,
)

MAX_QUERY_CHARS = int(os.environ.get("MAX_QUERY_CHARS", "2000"))

# Agents print LLM output containing characters outside Windows' default cp1252
# stdout encoding, which would raise UnicodeEncodeError mid-graph.
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        _stream.reconfigure(encoding="utf-8", errors="replace")


app = FastAPI()

# --- CORS Configuration ---
_allowed_origins = [o.strip() for o in os.environ.get("ALLOWED_ORIGINS", "").split(",") if o.strip()]
_app_env = (os.environ.get("ENV") or os.environ.get("APP_ENV") or "").strip().lower()
if _app_env == "development" and "http://localhost:3000" not in _allowed_origins:
    _allowed_origins.append("http://localhost:3000")

app.add_middleware(
    CORSMiddleware,
    allow_origins=_allowed_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["X-RateLimit-Limit", "X-RateLimit-Remaining", "X-RateLimit-Reset", "Retry-After"],
)


def rate_limited(e: QuotaExceeded, user_id: str) -> HTTPException:
    resets_at = next_reset()
    now_utc = datetime.now(timezone.utc)
    retry_after = max(int((resets_at - now_utc).total_seconds()), 1)
    detail = {
        "code": e.kind,
        "limit": e.limit,
        "used": e.limit,
        "resetsAt": resets_at.isoformat(),
    }
    if e.kind == "daily_limit_reached":
        headers = {
            "Retry-After": str(retry_after),
            "X-RateLimit-Limit": str(e.limit),
            "X-RateLimit-Remaining": "0",
            "X-RateLimit-Reset": resets_at.isoformat(),
        }
    else:
        headers = {
            "Retry-After": str(retry_after),
        }

    log_event(
        service="lumen",
        event_type="rate_limit_hit",
        severity="info",
        node_or_route="rate_limit",
        message=f"Rate limit hit: {e.kind}",
        context={"user_id": user_id, "kind": e.kind, "limit": e.limit},
    )
    return HTTPException(status_code=429, detail=detail, headers=headers)


# --- Authenticated Endpoints ---
@app.get("/sessions")
async def list_sessions(user_id: str = Depends(get_verified_user_id)):
    def _fetch():
        with user_scoped_connection(user_id) as conn:
            return conn.execute(
                "SELECT thread_id, title, created_at, updated_at "
                "FROM chat_sessions WHERE user_id = %s ORDER BY updated_at DESC",
                (user_id,),
            ).fetchall()

    rows = await run_in_threadpool(_fetch)
    return {
        "sessions": [
            {
                "id": r["thread_id"] if isinstance(r, dict) else r[0],
                "title": r["title"] if isinstance(r, dict) else r[1],
                "createdAt": (r["created_at"] if isinstance(r, dict) else r[2]).isoformat(),
                "updatedAt": (r["updated_at"] if isinstance(r, dict) else r[3]).isoformat(),
            }
            for r in rows
        ]
    }


class SessionRenameRequest(BaseModel):
    title: str


@app.patch("/sessions/{thread_id}")
async def rename_session(
    thread_id: str,
    body: SessionRenameRequest,
    user_id: str = Depends(get_verified_user_id),
):
    title = (body.title or "").strip()[:120]
    if not title:
        raise HTTPException(status_code=400, detail="Title cannot be empty.")
    await run_in_threadpool(assert_thread_owned, user_id, thread_id)

    def _update():
        with user_scoped_connection(user_id) as conn:
            conn.execute(
                "UPDATE chat_sessions SET title = %s, updated_at = now() WHERE thread_id = %s AND user_id = %s",
                (title, thread_id, user_id),
            )

    await run_in_threadpool(_update)
    return {"id": thread_id, "title": title}


@app.delete("/sessions/{thread_id}")
async def delete_session(
    thread_id: str,
    user_id: str = Depends(get_verified_user_id),
):
    await run_in_threadpool(assert_thread_owned, user_id, thread_id)

    def _delete():
        with user_scoped_connection(user_id) as conn:
            conn.execute(
                "DELETE FROM chat_sessions WHERE thread_id = %s AND user_id = %s",
                (thread_id, user_id),
            )
        checkpointer.delete_thread(thread_id)

    await run_in_threadpool(_delete)
    return {"deleted": True, "id": thread_id}


@app.get("/usage")
async def read_usage(user_id: str = Depends(get_verified_user_id)):
    quota = await run_in_threadpool(get_usage, user_id)
    return {
        "limit": quota.limit,
        "used": quota.used,
        "remaining": quota.remaining,
        "resetsAt": quota.resets_at.isoformat(),
    }


def _agui_sse_stream(
    generator_factory: Callable[[], Generator[str, None, None]],
    thread_id: str,
    run_id: str,
    log_route: str,
    log_context: dict[str, Any],
    request: Request | None = None,
    extra_headers: dict[str, str] | None = None,
    on_exception: Callable[[Exception], None] | None = None,
):
    async def event_generator():
        cancel_event = threading.Event()
        try:
            loop = asyncio.get_running_loop()
            queue: asyncio.Queue = asyncio.Queue()

            def run_stream():
                gen = generator_factory()
                try:
                    for frame in gen:
                        if cancel_event.is_set():
                            break
                        asyncio.run_coroutine_threadsafe(queue.put(frame), loop)
                    asyncio.run_coroutine_threadsafe(queue.put(None), loop)
                except Exception as e:
                    if on_exception:
                        try:
                            on_exception(e)
                        except Exception as ex:
                            print("on_exception in agui_sse_stream failed:", ex)
                    error_id = uuid.uuid4().hex[:8]
                    log_event(
                        service="lumen",
                        event_type="api_exception",
                        severity="error",
                        node_or_route=log_route,
                        message=f"{e} (error_id={error_id})",
                        context=log_context,
                    )
                    from ag_ui.core import RunErrorEvent
                    asyncio.run_coroutine_threadsafe(
                        queue.put(encode_event(RunErrorEvent(message=f"Something went wrong. (Reference: {error_id})", code="internal_error"))),
                        loop,
                    )
                    asyncio.run_coroutine_threadsafe(queue.put(None), loop)
                finally:
                    gen.close()

            loop.run_in_executor(None, run_stream)

            last_emit = loop.time()
            while True:
                if request is not None and await request.is_disconnected():
                    cancel_event.set()
                    break
                try:
                    frame = await asyncio.wait_for(queue.get(), timeout=1.0)
                except asyncio.TimeoutError:
                    if loop.time() - last_emit >= 15.0:
                        last_emit = loop.time()
                        yield ": keepalive\n\n"
                    continue
                if frame is None:
                    break
                last_emit = loop.time()
                yield frame
        except Exception as e:
            if on_exception:
                try:
                    on_exception(e)
                except Exception as ex:
                    print("on_exception in agui event_generator failed:", ex)
            error_id = uuid.uuid4().hex[:8]
            from ag_ui.core import RunErrorEvent
            yield encode_event(RunErrorEvent(message=f"Something went wrong. (Reference: {error_id})", code="internal_error"))
        finally:
            cancel_event.set()

    response_headers = {
        "Cache-Control": "no-cache, no-transform",
        "Connection": "keep-alive",
        "X-Accel-Buffering": "no",
        "Content-Type": "text/event-stream",
        "X-Thread-Id": thread_id,
        "X-Run-Id": run_id,
    }
    if extra_headers:
        response_headers.update(extra_headers)

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers=response_headers,
    )


@app.post("/agent")
async def run_agent_endpoint(
    body: RunAgentInput,
    request: Request,
    user_id: str = Depends(get_verified_user_id),
):
    thread_id = body.thread_id or str(uuid.uuid4())
    run_id = body.run_id or str(uuid.uuid4())
    config = {"configurable": {"thread_id": thread_id}}

    resume_entries = list(body.resume or [])
    current_state = await run_in_threadpool(graph.get_state, config)
    open_ids = get_pending_interrupt_ids(current_state)
    fallback_id = _FALLBACK_INTERRUPT_IDS.get(thread_id)
    if not open_ids and fallback_id and getattr(current_state, "next", None):
        open_ids = [fallback_id]

    if resume_entries:
        await run_in_threadpool(assert_thread_owned, user_id, thread_id)
        if not getattr(current_state, "next", None) or not open_ids:
            raise HTTPException(status_code=409, detail="This conversation is not waiting for approval.")

        entry = resume_entries[0]
        if entry.interrupt_id not in open_ids:
            usage = await run_in_threadpool(get_usage, user_id)
            return _agui_sse_stream(
                generator_factory=lambda: agui_error_stream(thread_id, run_id, "invalid_interrupt_id", "Interrupt ID does not match the pending approval."),
                thread_id=thread_id,
                run_id=run_id,
                log_route="/agent",
                log_context={"user_id": user_id, "thread_id": thread_id, "run_id": run_id},
                request=request,
                extra_headers=usage_headers(usage),
            )

        if entry.status == "cancelled":
            command_resume: dict[str, Any] = {"action": "reject"}
        elif entry.status == "resolved":
            payload = entry.payload if isinstance(entry.payload, dict) else {}
            action = payload.get("action")
            if action not in {"approve", "edit", "reject"}:
                usage = await run_in_threadpool(get_usage, user_id)
                return _agui_sse_stream(
                    generator_factory=lambda: agui_error_stream(thread_id, run_id, "invalid_resume_payload", "Resume payload action must be approve, edit, or reject."),
                    thread_id=thread_id,
                    run_id=run_id,
                    log_route="/agent",
                    log_context={"user_id": user_id, "thread_id": thread_id, "run_id": run_id},
                    request=request,
                    extra_headers=usage_headers(usage),
                )
            command_resume = {"action": action}
            if action == "edit":
                edited_query = str(payload.get("editedQuery") or payload.get("edited_query") or "").strip()
                if not edited_query or len(edited_query) > MAX_QUERY_CHARS:
                    usage = await run_in_threadpool(get_usage, user_id)
                    return _agui_sse_stream(
                        generator_factory=lambda: agui_error_stream(thread_id, run_id, "invalid_resume_payload", "editedQuery is required and must be within length limits."),
                        thread_id=thread_id,
                        run_id=run_id,
                        log_route="/agent",
                        log_context={"user_id": user_id, "thread_id": thread_id, "run_id": run_id},
                        request=request,
                        extra_headers=usage_headers(usage),
                    )
                command_resume["edited_query"] = edited_query
        else:
            usage = await run_in_threadpool(get_usage, user_id)
            return _agui_sse_stream(
                generator_factory=lambda: agui_error_stream(thread_id, run_id, "invalid_resume_status", "Unsupported resume status."),
                thread_id=thread_id,
                run_id=run_id,
                log_route="/agent",
                log_context={"user_id": user_id, "thread_id": thread_id, "run_id": run_id},
                request=request,
                extra_headers=usage_headers(usage),
            )

        ticket: QuotaTicket | None = None
        edited_q: str | None = None
        if command_resume["action"] == "edit":
            edited_q = command_resume["edited_query"]
            hit = await run_in_threadpool(get_cached, edited_q)
            if hit is not None:
                try:
                    await run_in_threadpool(ensure_session_row, user_id, thread_id, edited_q)
                    await run_in_threadpool(seed_thread_from_cache, thread_id, edited_q, hit["payload"])
                    usage = await run_in_threadpool(get_usage, user_id)
                    return _agui_sse_stream(
                        generator_factory=lambda: agui_cached_stream(thread_id, run_id, hit),
                        thread_id=thread_id,
                        run_id=run_id,
                        log_route="/agent",
                        log_context={"user_id": user_id, "thread_id": thread_id, "run_id": run_id, "action": "edit", "cached": True},
                        request=request,
                        extra_headers=usage_headers(usage),
                    )
                except Exception as ex:
                    print("AG-UI cache hit handling failed on edit resume, falling back:", ex)
            try:
                quota = await run_in_threadpool(consume_quota, user_id)
            except QuotaExceeded as e:
                raise rate_limited(e, user_id)
            ticket = QuotaTicket(user_id, quota.day)
            extra_hdrs = usage_headers(quota)
            try:
                await run_in_threadpool(ensure_session_row, user_id, thread_id, edited_q)
            except Exception:
                ticket.refund_once()
                raise
        else:
            usage = await run_in_threadpool(get_usage, user_id)
            extra_hdrs = usage_headers(usage)

        def on_exception_resume(_ex: Exception):
            if ticket:
                ticket.refund_once()

        def on_final_resume(final_values: dict[str, Any]):
            if edited_q:
                cache_payload = build_cache_payload_from_values(final_values)
                if is_cacheable(cache_payload):
                    put_cached(edited_q, cache_payload)

        def resume_stream_factory():
            try:
                for frame in agui_run_stream(
                    thread_id=thread_id,
                    run_id=run_id,
                    query="",
                    command_resume=command_resume,
                    on_final_values=on_final_resume if edited_q else None,
                ):
                    if ticket and ('"type":"RUN_ERROR"' in frame or '"type": "RUN_ERROR"' in frame):
                        ticket.refund_once()
                    yield frame
            except Exception:
                if ticket:
                    ticket.refund_once()
                raise

        return _agui_sse_stream(
            generator_factory=resume_stream_factory,
            thread_id=thread_id,
            run_id=run_id,
            log_route="/agent",
            log_context={"user_id": user_id, "thread_id": thread_id, "run_id": run_id, "action": command_resume["action"]},
            request=request,
            extra_headers=extra_hdrs,
            on_exception=on_exception_resume,
        )

    await run_in_threadpool(assert_thread_access, user_id, thread_id)

    if getattr(current_state, "next", None) and open_ids:
        usage = await run_in_threadpool(get_usage, user_id)
        return _agui_sse_stream(
            generator_factory=lambda: agui_error_stream(thread_id, run_id, "missing_resume", "This conversation is waiting for approval. Provide resume[] to continue."),
            thread_id=thread_id,
            run_id=run_id,
            log_route="/agent",
            log_context={"user_id": user_id, "thread_id": thread_id, "run_id": run_id},
            request=request,
            extra_headers=usage_headers(usage),
        )

    query = extract_last_user_query(body)
    if not query:
        raise HTTPException(status_code=400, detail="Can't fetch results without a query.")
    if len(query) > MAX_QUERY_CHARS:
        raise HTTPException(
            status_code=422,
            detail=f"Query exceeds maximum allowed length of {MAX_QUERY_CHARS} characters.",
        )

    is_new_thread = not bool(getattr(current_state, "values", None))
    if is_new_thread:
        hit = await run_in_threadpool(get_cached, query)
        if hit is not None:
            try:
                await run_in_threadpool(ensure_session_row, user_id, thread_id, query)
                await run_in_threadpool(seed_thread_from_cache, thread_id, query, hit["payload"])
                usage = await run_in_threadpool(get_usage, user_id)
                return _agui_sse_stream(
                    generator_factory=lambda: agui_cached_stream(thread_id, run_id, hit),
                    thread_id=thread_id,
                    run_id=run_id,
                    log_route="/agent",
                    log_context={"query": query, "user_id": user_id, "thread_id": thread_id, "run_id": run_id, "cached": True},
                    request=request,
                    extra_headers=usage_headers(usage),
                )
            except Exception as ex:
                print("AG-UI cache hit handling failed, falling back to pipeline:", ex)

    try:
        quota = await run_in_threadpool(consume_quota, user_id)
    except QuotaExceeded as e:
        raise rate_limited(e, user_id)

    ticket = QuotaTicket(user_id, quota.day)
    try:
        await run_in_threadpool(ensure_session_row, user_id, thread_id, query)
    except Exception:
        ticket.refund_once()
        raise

    def on_exception(_ex: Exception):
        ticket.refund_once()

    def on_final_new(final_values: dict[str, Any]):
        if is_new_thread:
            cache_payload = build_cache_payload_from_values(final_values)
            if is_cacheable(cache_payload):
                put_cached(query, cache_payload)

    def stream_factory():
        try:
            for frame in agui_run_stream(
                thread_id=thread_id,
                run_id=run_id,
                query=query,
                on_final_values=on_final_new,
            ):
                if '"type":"RUN_ERROR"' in frame or '"type": "RUN_ERROR"' in frame:
                    ticket.refund_once()
                yield frame
        except Exception:
            ticket.refund_once()
            raise

    return _agui_sse_stream(
        generator_factory=stream_factory,
        thread_id=thread_id,
        run_id=run_id,
        log_route="/agent",
        log_context={"query": query, "user_id": user_id, "thread_id": thread_id, "run_id": run_id},
        request=request,
        extra_headers=usage_headers(quota),
        on_exception=on_exception,
    )


# --- Public Endpoints ---
@app.get("/health")
async def health_check():
    try:
        def _ping():
            with pool.connection() as conn:
                conn.execute("SELECT 1")
        await run_in_threadpool(_ping)
        return {"status": "ok", "db": "reachable"}
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE, 
            detail=f"DB unreachable: {str(e)}"
        )