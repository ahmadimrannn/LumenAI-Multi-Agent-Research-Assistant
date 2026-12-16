from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
from dotenv import load_dotenv
from langchain_tavily import TavilySearch
from config.settings import EXCLUDE_DOMAINS

load_dotenv()

TAVILY_TIMEOUT_SECONDS = 20


def invoke_tavily(query: str) -> list:
  tavily = TavilySearch(
    max_results=10,
    search_depth="advanced",
    exclude_domains=EXCLUDE_DOMAINS,
  )
  executor = ThreadPoolExecutor(max_workers=1)
  future = executor.submit(tavily.invoke, {"query": query})
  try:
    response = future.result(timeout=TAVILY_TIMEOUT_SECONDS)
  except FuturesTimeoutError:
    print(f"[tavily_invoke] timed out after {TAVILY_TIMEOUT_SECONDS}s")
    return []
  except Exception as e:
    print(f"[tavily_invoke] error: {e}")
    return []
  finally:
    executor.shutdown(wait=False)

  if not isinstance(response, dict):
    return []
  results = response.get("results", [])
  return results if isinstance(results, list) else []