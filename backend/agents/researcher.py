from dotenv import load_dotenv
from langchain_core.messages import AIMessage
from langgraph.config import get_stream_writer
from config.settings import MAX_RETRIES
from .agents_state import AgentsState
from utils.tavily_invoke import invoke_tavily 
from config.llm import llm
from langchain_core.messages import HumanMessage
from event_logger import log_event
from utils.extract_text import extract_text

load_dotenv()

def researcher_agent(state: AgentsState):
  """Gets raw tavily search results"""

  query = state['query']
  original_query = state.get('original_query', "")

  retry_history = state.get('retry_history', [])

  try:
    attempt = len(retry_history) + 1
    get_stream_writer()({
      "node": "researcher",
      "label": f"Searching sources (attempt {attempt})",
      "current": attempt,
      "total": MAX_RETRIES + 1,
    })
  except Exception:
    pass

  if len(retry_history) == 0:
    result = invoke_tavily(query=query)

    agent_message = f"Here are the search results based on the query {query}. \n\n 🔍 Search Results: {result[:2]}"

  else:
    correction_hint = retry_history[-1]["correction_hint"]
    previous_query = retry_history[-1]["previous_query"]

    new_query_prompt = f"""
      Original question: "{original_query}"
      Previous search query: "{previous_query}"
      It failed for this reason: {correction_hint}.

      - If correction_hint is "broaden": make the query less specific, remove narrow qualifiers, search for the general topic.
      - If correction_hint is "seek_context": the topic is correct but results are too short/shallow (e.g., just a number or one-line fact). Rewrite the query to surface pages with more surrounding explanation — drop narrow qualifiers, ask for background, mechanism, or context rather than just the isolated fact.
      - If correction_hint is "pivot_angle": keep the same topic but rephrase using different keywords or a different framing of intent — do not just add synonyms.

      Important: stay grounded in the original question above. If your rewrite is drifting toward
      a different subject than the original question, pull back toward the original instead of
      continuing further away.

      Return ONLY the rewritten query string, nothing else.
    """

    try:
      response = llm.invoke([HumanMessage(content=new_query_prompt)])
      refined_query = extract_text(response).strip() or previous_query
    except Exception:
      refined_query = previous_query
    result = invoke_tavily(query=refined_query)

    agent_message = f"Here are the search results based on the query {refined_query}. \n\n 🔍 Search Results: {result[:2]}"

  query_used = refined_query if len(retry_history) > 0 else query

  print("Researcher Done ✅")
  log_event(
    service="lumen", event_type="researcher_completed", severity="info",
    node_or_route="researcher",
    message="Researcher fetched external search results.",
    context={
      "retry_count": len(retry_history),
      "query_used": query_used,
      "result_count": len(result),
      "knowledge_source": "external_knowledge",
    },
  )

  return {
    "messages": [AIMessage(content=agent_message)],
    "search_results": result,
    "knowledge_source": "external_knowledge",
    "query": query_used # Update the query state with the latest query if the length of retry history > 0, otherwise keep the old query in the query state
  }