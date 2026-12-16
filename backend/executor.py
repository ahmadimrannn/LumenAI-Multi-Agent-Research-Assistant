import uuid
from dotenv import load_dotenv
from typing import Generator, Any
import traceback

from utils.make_serializable import make_serializable

from graph_builder import graph
from resume_graph import resume_graph

load_dotenv()



from langchain_core.messages import AIMessage, HumanMessage

def _build_initial_state(query: str) -> dict:
    """Full state for a brand-new thread."""
    return {
        "query": query,
        "original_query": query,
        "is_valid": True,
        "requires_approval": False,
        "approval_status": "",
        "approval_history": [],
        "termination_reason": "",
        "classifier_reason": "",
        "requires_external_research": True,
        "knowledge_source": "",
        "knowledge_content": "",
        "retry_history": [],
        "findings": "",
        "search_results": [],
        "source_verdicts": {},
        "raw_search_results": [],
        "evidence_extracted": [],
        "extraction_failed": False,
        "conflicts_analysis": [],
        "conflict_analysis_failed": False,
        "messages": [],
        "next_agent": "",
        "degraded": False,
        "degraded_reasons": [],
        "route": "",
    }


def seed_thread_from_cache(thread_id: str, query: str, payload: dict) -> None:
    """Writes the cached result into the thread's checkpoint so follow-ups work seamlessly."""
    config = {"configurable": {"thread_id": thread_id}}
    values = _build_initial_state(query)

    findings = payload.get("response", "")
    search_results = payload.get("search_results", [])
    raw_search_results = payload.get("raw_search_results", [])
    evidence_extracted = payload.get("evidence_extracted", [])
    conflicts_analysis = payload.get("conflicts_analysis", [])
    requires_external_research = payload.get("requires_external_research", False)
    knowledge_source = payload.get("knowledge_source", "external_research" if requires_external_research else "internal_knowledge")

    report_summary = f"""
    Report Writer completed successfully.

    Report Status: Normal

    Sources Used: {len(search_results)}

    Report Length: {len(findings.split())} words

    Next Agent -> END
    """.strip()

    values.update({
        "findings": findings,
        "knowledge_source": knowledge_source,
        "knowledge_content": payload.get("knowledge_content", ""),
        "requires_external_research": requires_external_research,
        "search_results": search_results,
        "raw_search_results": raw_search_results,
        "evidence_extracted": evidence_extracted,
        "conflicts_analysis": conflicts_analysis,
        "degraded": False,
        "degraded_reasons": [],
        "termination_reason": "",
        "route": "end",
        "next_agent": "end",
        "messages": [
            HumanMessage(content=query),
            AIMessage(content=report_summary),
        ],
    })
    graph.update_state(config, values, as_node="report_writer")


def cached_events(thread_id: str, cached: dict) -> Generator[dict[str, Any], None, None]:
    created_at = cached["created_at"]
    cached_at_str = created_at.isoformat() if hasattr(created_at, "isoformat") else str(created_at)
    yield {
        "type": "completed",
        "status": "completed",
        "thread_id": thread_id,
        **cached["payload"],
        "messages": [],
        "cached": True,
        "cached_at": cached_at_str,
    }


def graph_executor_stream(
    query: str, thread_id: str
) -> Generator[dict[str, Any], None, None]:
    config = {"configurable": {"thread_id": thread_id}}

    try:
        existing = graph.get_state(config)
        is_continuation = bool(existing.values)

        if is_continuation:
            input_state = _build_initial_state(query)
            input_state["messages"] = [{"role": "user", "content": query}]
        else:
            input_state = _build_initial_state(query)

        for event in graph.stream(
            input_state,
            config=config,
            stream_mode="updates",
        ):
            yield {
                "type": "node_update",
                "thread_id": thread_id,
                "data": make_serializable(event),          # ← FIXED
            }

        final_state = graph.get_state(config)

        if final_state.next:
            interrupt_value = None
            if final_state.tasks:
                for task in final_state.tasks:
                    if getattr(task, "interrupts", None):
                        interrupt_value = task.interrupts[0].value
                        break

            yield {
                "type": "interrupted",
                "status": "interrupted",
                "thread_id": thread_id,
                "interrupt": make_serializable(interrupt_value),
            }
        else:
            values = final_state.values or {}

            yield {
                "type": "completed",
                "status": "completed",
                "thread_id": thread_id,
                "response": values.get("findings", ""),
                "requires_external_research": values.get("requires_external_research"),
                "knowledge_source": values.get("knowledge_source"),
                "termination_reason": values.get("termination_reason", ""),
                "messages": make_serializable(values.get("messages", [])),
                "search_results": make_serializable(values.get("search_results", [])),
                "raw_search_results": make_serializable(values.get("raw_search_results", [])),
                "evidence_extracted": make_serializable(values.get("evidence_extracted", [])),
                "conflicts_analysis": make_serializable(values.get("conflicts_analysis", [])),
                "degraded": values.get("degraded", False),
                "retry_history": make_serializable(values.get("retry_history", [])),
            }

    except Exception:
        error_id = uuid.uuid4().hex[:8]
        tb = traceback.format_exc()
        print(f"STREAM ERROR [thread_id={thread_id}, error_id={error_id}]:\n{tb}")
        yield {
            "type": "error",
            "status": "error",
            "thread_id": thread_id,
            "error_id": error_id,
            "error": f"Something went wrong. Please try again. (Reference: {error_id})",
        }


def graph_executor(query: str, thread_id: str):
    """Synchronous wrapper – useful for the __main__ block and quick tests."""
    final = None
    for event in graph_executor_stream(query, thread_id):
        if event["type"] in ("completed", "interrupted"):
            final = event
    return final


if __name__ == "__main__":
    thread_id = str(uuid.uuid4())
    print("Thread ID:", thread_id)

    result = None
    for event in graph_executor_stream("what is recursion in programming?", thread_id):
        print("EVENT:", event["type"])
        if event["type"] in ("completed", "interrupted"):
            result = event

    while result and result["status"] == "interrupted":
        print("\nExecution stopped for human approval")
        print("Interrupt:", result.get("interrupt"))

        while True:
            choice = input(
                "\nChoose (approve / reject / edit): "
            ).strip().lower()
            if choice in {"approve", "reject", "edit"}:
                break
            print("Invalid choice")

        edited_query = None
        if choice == "edit":
            edited_query = input("Enter new query: ").strip()

        result = resume_graph(
            thread_id=result["thread_id"],
            action=choice,
            edited_query=edited_query,
        )

    if result:
        if result.get("termination_reason"):
            print("Workflow Terminated.")
            print("Reason:", result["termination_reason"])
        else:
            print("Workflow completed successfully.")
            print(f"Response: {result.get('response', '')[:300]}...")
            print("Knowledge Source:", result.get("knowledge_source"))
            print("Requires research:", result.get("requires_external_research"))