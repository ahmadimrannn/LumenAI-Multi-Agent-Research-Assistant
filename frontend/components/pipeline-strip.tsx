"use client"
import { useState } from "react"
import { Check, ChevronRight, Minus, X } from "lucide-react"
import type { Turn, PipelineStep } from "@/lib/types"
import { nodeLabel } from "@/lib/nodes"
import { cn } from "@/lib/utils"

function formatElapsed(start?: string | null, end?: string | null): string | null {
  if (!start || !end) return null
  const ms = new Date(end).getTime() - new Date(start).getTime()
  if (Number.isNaN(ms) || ms < 0) return null
  if (ms < 1000) return `${ms}ms`
  return `${(ms / 1000).toFixed(1)}s`
}

function totalElapsed(steps: PipelineStep[]): string | null {
  const starts = steps.map((s) => s.startedAt).filter(Boolean).map((s) => new Date(s!).getTime())
  const ends = steps.map((s) => s.endedAt).filter(Boolean).map((s) => new Date(s!).getTime())
  if (starts.length === 0 || ends.length === 0) return null
  const sec = Math.max(0, Math.round((Math.max(...ends) - Math.min(...starts)) / 1000))
  return `${sec}s`
}

function stepSummary(step: PipelineStep, turn: Turn): string | null {
  const st = turn.state
  if (turn.activity && turn.activity.node === step.id && step.status === "running") {
    return turn.activity.label
  }
  if (step.id === "researcher") {
    if (st?.retries && st.retries > 0 && step.status === "running") {
      return `Searching again (attempt ${st.retries + 1})`
    }
    if (st?.sources && st.sources.length > 0) {
      return `${st.sources.length} sources found`
    }
  }
  if (step.id === "source_critic" && st?.sources && st.sources.length > 0) {
    const kept = st.sources.filter((s) => s.verdict === "kept").length
    return `Kept ${kept} of ${st.sources.length}`
  }
  if (step.id === "evidence_extractor" && st) {
    if (st.extractionFailed) return "Extraction failed"
    if (st.evidenceCount > 0) return `${st.evidenceCount} evidence items`
  }
  if (step.id === "conflicts_analyst" && st) {
    if (st.conflictAnalysisFailed) return "Check failed"
    return `${st.conflicts.length} conflict${st.conflicts.length === 1 ? "" : "s"}`
  }
  return step.summary ?? null
}

export function PipelineStrip({ turn }: { turn: Turn }) {
  const isLive = turn.status === "streaming"
  const [manualOpen, setManualOpen] = useState<boolean | null>(null)
  const isOpen = manualOpen !== null ? manualOpen : isLive

  const rawSteps = turn.pipeline ?? []
  // Show only nodes that run on this route (hide skipped unless all pending)
  const visibleSteps = rawSteps.filter((s) => s.status !== "skipped")
  if (visibleSteps.length === 0 && !isLive) return null

  const runningStep = visibleSteps.find((s) => s.status === "running")
  const totalTime = totalElapsed(visibleSteps)
  const keptCount = (turn.sources ?? []).filter((s) => s.verdict === "kept").length
  const conflictCount = turn.state?.conflicts.length ?? 0

  const headerText = isLive
    ? runningStep
      ? turn.activity?.node === runningStep.id
        ? turn.activity.label
        : nodeLabel(runningStep.id)
      : "Starting research"
    : turn.cached
    ? "Loaded from saved result"
    : turn.state?.route === "research"
    ? `Researched${totalTime ? ` in ${totalTime}` : ""}, ${keptCount} source${keptCount === 1 ? "" : "s"}, ${conflictCount} conflict${conflictCount === 1 ? "" : "s"}`
    : `Answered${totalTime ? ` in ${totalTime}` : ""}`

  return (
    <div className="rounded-lg border border-border bg-card/60 px-3 py-2 text-xs">
      <button
        type="button"
        onClick={() => setManualOpen(!isOpen)}
        aria-expanded={isOpen}
        className="flex w-full items-center justify-between gap-2 text-left text-muted-foreground hover:text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
      >
        <span className="flex items-center gap-2 min-w-0">
          {isLive ? (
            <span className="size-1.5 rounded-full bg-primary animate-pulse shrink-0" />
          ) : (
            <Check className="size-3.5 text-[var(--status-kept)] shrink-0" />
          )}
          <span className={cn("truncate font-medium", isLive && "lumen-shimmer")} aria-live="polite">
            {headerText}
          </span>
        </span>
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 transition-transform duration-150",
            isOpen && "rotate-90",
          )}
        />
      </button>

      {isOpen && visibleSteps.length > 0 && (
        <ul className="mt-2.5 space-y-1.5 border-t border-border/60 pt-2">
          {visibleSteps.map((step) => {
            const summary = stepSummary(step, turn)
            const elapsed = formatElapsed(step.startedAt, step.endedAt)
            return (
              <li key={step.id} className="flex items-center justify-between gap-3 py-0.5">
                <div className="flex items-center gap-2 min-w-0">
                  {step.status === "running" && (
                    <span className="size-1.5 rounded-full bg-primary animate-pulse shrink-0" />
                  )}
                  {step.status === "done" && (
                    <Check className="size-3.5 text-[var(--status-kept)] shrink-0" />
                  )}
                  {step.status === "failed" && (
                    <X className="size-3.5 text-[var(--status-danger)] shrink-0" />
                  )}
                  {step.status === "pending" && (
                    <span className="size-1.5 rounded-full bg-muted-foreground/40 shrink-0" />
                  )}
                  {step.status === "skipped" && (
                    <Minus className="size-3.5 text-[var(--status-discarded)] shrink-0" />
                  )}
                  <span
                    className={cn(
                      "truncate",
                      step.status === "running" ? "lumen-shimmer font-medium text-foreground" : "text-foreground/90",
                      step.status === "pending" && "text-muted-foreground",
                    )}
                  >
                    {nodeLabel(step.id)}
                  </span>
                  {summary && (
                    <span className="truncate text-muted-foreground">· {summary}</span>
                  )}
                </div>
                {elapsed && (
                  <span className="text-[11px] tabular-nums text-muted-foreground shrink-0">
                    {elapsed}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
