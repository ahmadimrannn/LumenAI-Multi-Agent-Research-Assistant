export type PipelineStepStatus = "pending" | "running" | "done" | "skipped" | "failed"

export interface PipelineStep {
  id: string
  label: string
  status: PipelineStepStatus
  startedAt: string | null
  endedAt: string | null
  summary: string | null
}

export interface SourceItem {
  n: number
  url: string
  title: string
  domain: string
  verdict: "kept" | "discarded"
  reason: string
}

export interface LumenActivity {
  node: string
  label: string
  current?: number
  total?: number
}

export interface LumenAgentState {
  route: "conversational" | "direct" | "research" | ""
  pipeline: PipelineStep[]
  sources: SourceItem[]
  evidenceCount: number
  conflicts: Record<string, unknown>[]
  missingInfo: string[]
  degraded: boolean
  extractionFailed: boolean
  conflictAnalysisFailed: boolean
  retries: number
  cached: boolean
  cachedAt: string | null
  terminationReason: string
  degradedReasons: string[]
  findings: string
}

export interface LumenInterruptPayload {
  id?: string
  reason?: string
  message?: string
  responseSchema?: {
    properties?: Record<string, unknown>
  }
  metadata?: {
    query?: string
    classifierReason?: string
  }
  query?: string
  classifier_reason?: string
}

export type TurnStatus = "streaming" | "completed" | "interrupted" | "terminated" | "error" | "stopped"

export interface Turn {
  id: string
  query: string
  editedQuery?: string
  approvalDecision?: "approved" | "rejected" | "edited"
  status: TurnStatus
  progressSteps: string[]
  pipeline?: PipelineStep[]
  activity?: LumenActivity
  sources?: SourceItem[]
  state?: LumenAgentState
  response?: string
  knowledgeSource?: string
  requiresExternalResearch?: boolean
  degraded?: boolean
  terminationReason?: string
  interrupt?: LumenInterruptPayload | unknown
  errorMessage?: string
  cached?: boolean
  cachedAt?: string
  errorCode?: "daily_limit_reached" | "service_busy"
}

export interface Usage {
  limit: number
  used: number
  remaining: number
  resetsAt: string
}

export interface Session {
  id: string
  title: string
  createdAt: string
  updatedAt: string
}
