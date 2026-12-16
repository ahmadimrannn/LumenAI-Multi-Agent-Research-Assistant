export const NODE_LABELS: Record<string, string> = {
  query_classifier: "Understand the question",
  direct_knowledge_agent: "Check internal knowledge",
  human_approval: "Review before running",
  researcher: "Search",
  supervisor: "Review results",
  source_critic: "Check sources",
  evidence_extractor: "Extract evidence",
  conflicts_analyst: "Compare claims",
  report_writer: "Write report",
}

export function nodeLabel(node: string): string {
  return NODE_LABELS[node] ?? node.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase())
}
