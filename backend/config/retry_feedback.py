from typing_extensions import TypedDict

class RetryFeedback(TypedDict):
  attempt: int
  reason: str
  failed_metric: dict
  previous_query: str
  correction_hint: str