"use client"
import { useState } from "react"
import { Check, Copy, Download, X } from "lucide-react"
import type { Turn } from "@/lib/types"
import { useChatStore } from "@/store/chat-store"
import { MarkdownReport } from "@/components/markdown-report"
import { SourcesPanel } from "@/components/sources-panel"
import { HonestyStates } from "@/components/honesty-states"
import { cn } from "@/lib/utils"

export function exportReportMarkdown(turn: Turn) {
  const md = turn.response || ""
  const blob = new Blob([md], { type: "text/markdown;charset=utf-8" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = `${(turn.query || "lumen-report").slice(0, 48).replace(/[^a-z0-9-_]+/gi, "-").toLowerCase()}.md`
  a.click()
  URL.revokeObjectURL(url)
}

export function ReportCanvas({ turn }: { turn: Turn }) {
  const canvasTab = useChatStore((s) => s.canvasTab)
  const openCanvas = useChatStore((s) => s.openCanvas)
  const closeCanvas = useChatStore((s) => s.closeCanvas)
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    void navigator.clipboard?.writeText(turn.response || "")
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const keptSources = (turn.sources ?? []).filter((s) => s.verdict === "kept")
  const confidenceLabel = turn.state?.extractionFailed
    ? "Extraction failed"
    : turn.degraded
    ? "Degraded"
    : turn.cached
    ? "Cached"
    : "Verified"

  return (
    <aside
      aria-label="Report canvas"
      className="hidden lg:flex w-[45vw] max-w-[680px] min-w-[380px] shrink-0 flex-col border-l border-border bg-card h-full overflow-hidden"
    >
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-heading text-sm font-medium truncate text-foreground">
            {turn.query}
          </h2>
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium border",
              turn.degraded || turn.state?.extractionFailed
                ? "border-[var(--status-warning)]/40 text-[var(--status-warning)]"
                : "border-border text-muted-foreground",
            )}
          >
            {confidenceLabel}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy report"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          >
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
          <button
            type="button"
            onClick={() => exportReportMarkdown(turn)}
            aria-label="Export Markdown"
            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          >
            <Download className="size-3.5" />
            <span>Export</span>
          </button>
          <button
            type="button"
            onClick={closeCanvas}
            aria-label="Close report canvas"
            className="inline-flex items-center justify-center rounded p-1 text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          >
            <X className="size-4" />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-4 border-b border-border px-4 text-xs shrink-0" role="tablist" aria-label="Report sections">
        <button
          type="button"
          role="tab"
          id="tab-report"
          aria-controls="panel-report"
          aria-selected={canvasTab === "report"}
          onClick={() => openCanvas(turn.id, "report")}
          className={cn(
            "py-2.5 border-b-2 transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            canvasTab === "report"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          Report
        </button>
        <button
          type="button"
          role="tab"
          id="tab-sources"
          aria-controls="panel-sources"
          aria-selected={canvasTab === "sources"}
          onClick={() => openCanvas(turn.id, "sources")}
          className={cn(
            "py-2.5 border-b-2 transition-colors font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            canvasTab === "sources"
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground",
          )}
        >
          Sources ({keptSources.length})
        </button>
      </div>

      <div
        role="tabpanel"
        id={canvasTab === "report" ? "panel-report" : "panel-sources"}
        aria-labelledby={canvasTab === "report" ? "tab-report" : "tab-sources"}
        className="flex-1 overflow-y-auto p-5"
      >
        {canvasTab === "report" ? (
          turn.response ? (
            <>
              <HonestyStates turn={turn} showSections={true} />
              <MarkdownReport content={turn.response} sources={turn.sources} turnId={turn.id} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground">Streaming report...</p>
          )
        ) : (
          <SourcesPanel sources={turn.sources ?? []} />
        )}
      </div>
    </aside>
  )
}
