"use client"
import { FileText } from "lucide-react"
import type { Turn } from "@/lib/types"
import { useChatStore } from "@/store/chat-store"
import { MarkdownReport } from "@/components/markdown-report"
import { SourcesSummaryRow } from "@/components/sources-summary-row"
import { HonestyStates } from "@/components/honesty-states"
import { Button } from "@/components/ui/button"

interface ReportViewProps {
  turn: Turn
  shouldAnimate: boolean
}

export function ReportView({ turn }: ReportViewProps) {
  const openCanvas = useChatStore((s) => s.openCanvas)
  const isResearch = turn.state?.route === "research" || turn.requiresExternalResearch === true

  if (!turn.response) return null

  return (
    <div className="flex flex-col gap-3">
      {turn.sources && turn.sources.length > 0 && (
        <SourcesSummaryRow turnId={turn.id} sources={turn.sources} />
      )}

      {isResearch && (
        <div className="hidden lg:flex items-center justify-between rounded-lg border border-border bg-card px-4 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <FileText className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <div className="font-heading text-sm font-medium text-foreground truncate">
                Research report ready
              </div>
              <div className="text-xs text-muted-foreground">
                {(turn.response.split(/\s+/).filter(Boolean).length)} words
                {turn.degraded ? " · Degraded confidence" : ""}
              </div>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => openCanvas(turn.id, "report")}>
            Open report
          </Button>
        </div>
      )}

      <div className={isResearch ? "lg:hidden" : ""}>
        <HonestyStates turn={turn} showSections={true} />
        <MarkdownReport content={turn.response} sources={turn.sources} turnId={turn.id} />
      </div>
    </div>
  )
}
