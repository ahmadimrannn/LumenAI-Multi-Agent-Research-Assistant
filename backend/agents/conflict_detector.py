from agents.agents_state import AgentsState
from config.llm import llm
from langchain_core.messages import HumanMessage, AIMessage
import json
import re
import time
from event_logger import log_event
from utils.extract_text import extract_text

def conflicts_analysis_agent(state: AgentsState):
  """Compare the extracted evidences to find conflicts between sources."""

  original_query = state.get('original_query', "")
  extracted_evidence = state.get('evidence_extracted', [])

  json_schema = """
{
  "topics": [
    {
      "topic": "",
      "summary": "",
      "evidence": [
        {
          "source_index": 1,
          "statement": "",
          "supporting_details": [],
          "statistics": [
            {
              "metric": "",
              "value": "",
              "unit": "",
              "date": "",
              "context": ""
            }
          ],
          "events": [
            {
              "date": "",
              "event": ""
            }
          ]
        }
      ]
    }
  ],

  "conflicts": [
    {
      "subject": "",
      "metric": "",
      "description": "",
      "reported_values": [
        {
          "source_index": 1,
          "value": "",
          "date": "",
          "context": ""
        }
      ],
      "possible_reason": ""
    }
  ],

  "consensus": [
    {
      "subject": "",
      "finding": "",
      "supporting_sources": [],
      "supporting_evidence": []
    }
  ],

  "complementary_information": [
    {
      "subject": "",
      "description": "",
      "source_index": "",
      "related_to": ""
    }
  ],

  "chronology": [
    {
      "date": "",
      "event": "",
      "source_index": ""
    }
  ],

  "missing_information": [
    ""
  ]
}
"""

  conflict_detector_prompt = f"""
You are a Conflict Detection Agent.

Your only responsibility is to analyze structured evidence extracted from multiple sources.

Do not summarize, write a report, rewrite evidence, remove evidence, infer new facts or decide which source is correct.

ORIGINAL USER QUERY
{original_query}

STRUCTURED EVIDENCE
{extracted_evidence}

TASK

Analyze every evidence object and classify it into one or more of the following:

- conflicts
- consistent_information
- complementary_information
- unique_information
- missing_information

RULES

- A conflict exists only when multiple sources report different values or statements about the same subject, metric or event during the same timeframe.
- Differences caused by different reporting dates, historical values or additional context are not conflicts unless they directly contradict one another.
- If multiple sources report the same information, group them under consistent_information.
- If one source adds new details that do not contradict other sources, classify them as complementary_information.
- If information appears in only one source and neither agrees nor conflicts with another source, classify it as unique_information.
- Do not discard any evidence.
- Every evidence object must appear in at least one category.
- If the user's query requires information that is absent from all extracted evidence, list it under missing_information.

SELF CHECK

Before returning verify:

✓ Every evidence object has been classified.
✓ Every genuine conflict has been preserved.
✓ No historical values were treated as conflicts solely because they differ from newer values.
✓ No complementary information was labeled as conflicting.
✓ No evidence has been omitted.

OUTPUT FORMAT

Return ONLY valid JSON.

Use the following schema exactly:

{json_schema}

Return ONLY JSON.
No markdown.
No explanations.
No additional text.
"""

  llm_error = None
  finish_reason = None
  raw_content = ""
  for attempt in range(2):
    try:
      response = llm.invoke([HumanMessage(content=conflict_detector_prompt)])
      finish_reason = (getattr(response, "response_metadata", None) or {}).get("finish_reason")
      raw_content = extract_text(response).strip()
      llm_error = None
    except Exception as e:
      llm_error = f"{type(e).__name__}: {e}"
      raw_content = ""
      finish_reason = None
    if raw_content or attempt == 1:
      break
    print(f"Conflict Detector LLM attempt {attempt + 1} failed (error={llm_error}, finish_reason={finish_reason}), retrying...")
    time.sleep(2)

  raw_content = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_content, flags=re.MULTILINE)

  failure_stage = None
  if llm_error:
    failure_stage = "llm_call"
  elif not raw_content.strip():
    failure_stage = "empty_response"
  else:
    try:
      json.loads(raw_content)
    except Exception as e:
      failure_stage = "json_parse"
      llm_error = f"{type(e).__name__}: {e}"

  parse_failed = failure_stage is not None
  if parse_failed:
    fail_message = {
      "llm_call": "Conflict detector LLM call failed — degraded=True",
      "empty_response": "Conflict detector LLM returned empty response — degraded=True",
      "json_parse": "Conflict detector failed to parse JSON — degraded=True",
    }[failure_stage]
    print(
      f"Conflict Detector failed [{failure_stage}]: {llm_error or 'empty response'} "
      f"(raw_content_length={len(raw_content)}, finish_reason={finish_reason})"
    )
    log_event(
      service="lumen", event_type="conflicts_analysis_failure", severity="critical",
      node_or_route="conflicts_analyst",
      message=fail_message,
      context={
        "failure_stage": failure_stage,
        "error": (llm_error or "")[:500],
        "raw_content_length": len(raw_content),
        "finish_reason": finish_reason,
      },
    )

  conflicts_analysis = [] if parse_failed else raw_content

  evidence_source_count = (
      len(extracted_evidence) if isinstance(extracted_evidence, list) else 0
  )

  failure_label = {
    "llm_call": "LLM CALL FAILURE — conflict check did not run",
    "empty_response": "EMPTY RESPONSE — conflict check did not run",
    "json_parse": "PARSE FAILURE — malformed JSON discarded",
  }.get(failure_stage, "FAILURE — conflict check did not run")

  agent_message = f"""
  ⚖️ Conflict Detector completed {"with " + failure_label if parse_failed else "successfully"}.

  Evidence Sources: {evidence_source_count}
  Next Agent → Report Writer
  """

  print("Conflict Detector Done ✅")
  log_event(
    service="lumen", event_type="conflicts_analysis_completed", severity="info",
    node_or_route="conflicts_analyst",
    message="Conflict analysis completed for the extracted evidence.",
    context={
      "evidence_source_count": evidence_source_count,
      "parse_failed": parse_failed,
      "route": "report_writer",
    },
  )

  return {
    "messages": [AIMessage(content=agent_message)],
    "conflicts_analysis": conflicts_analysis,
    "conflict_analysis_failed": parse_failed,
    "degraded": parse_failed or state.get("degraded", False),
    "next_agent": "report_writer"
  }

