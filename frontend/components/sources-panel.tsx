"use client"
import { useEffect, useState } from "react"
import { ChevronRight, ExternalLink } from "lucide-react"
import type { SourceItem } from "@/lib/types"
import { useChatStore } from "@/store/chat-store"
import { cn } from "@/lib/utils"

function DomainAvatar({ domain }: { domain: string }) {
  const letter = (domain.replace(/^www\./, "")[0] || "S").toUpperCase()
  return (
    <span
      aria-hidden="true"
      className="size-6 rounded-full bg-secondary border border-border flex items-center justify-center text-[11px] font-medium text-foreground shrink-0"
    >
      {letter}
    </span>
  )
}

function SourceCard({ source, highlighted }: { source: SourceItem; highlighted: boolean }) {
  return (
    <div
      id={`source-card-${source.n}`}
      className={cn(
        "rounded-lg border p-3 text-xs transition-colors",
        highlighted
          ? "border-primary bg-primary/5"
          : "border-border bg-background",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <DomainAvatar domain={source.domain} />
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex items-center justify-center rounded bg-secondary px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-foreground">
                {source.n}
              </span>
              <span className="text-[11px] text-muted-foreground truncate">
                {source.domain || "web"}
              </span>
              <span
                className={cn(
                  "text-[10px] font-medium uppercase tracking-wider",
                  source.verdict === "kept" ? "text-[var(--status-kept)]" : "text-[var(--status-discarded)]",
                )}
              >
                {source.verdict}
              </span>
            </div>
            <div className="font-medium text-sm text-foreground leading-snug">
              {source.title || source.url}
            </div>
            {source.reason && (
              <p className="text-muted-foreground leading-relaxed pt-0.5">
                {source.reason}
              </p>
            )}
          </div>
        </div>
        {source.url && (
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Open source ${source.n}`}
            className="p-1 text-muted-foreground hover:text-foreground shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ExternalLink className="size-3.5" />
          </a>
        )}
      </div>
    </div>
  )
}

export function SourcesPanel({ sources }: { sources: SourceItem[] }) {
  const highlightedSourceN = useChatStore((s) => s.highlightedSourceN)
  const [discardedOpen, setDiscardedOpen] = useState(false)

  const kept = sources.filter((s) => s.verdict === "kept")
  const discarded = sources.filter((s) => s.verdict === "discarded")

  useEffect(() => {
    if (highlightedSourceN == null) return
    if (discarded.some((s) => s.n === highlightedSourceN)) {
      setDiscardedOpen(true)
    }
    const el = document.getElementById(`source-card-${highlightedSourceN}`)
    el?.scrollIntoView({ behavior: "smooth", block: "nearest" })
  }, [highlightedSourceN, discarded])

  if (sources.length === 0) {
    return <p className="text-sm text-muted-foreground">No sources for this run.</p>
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2.5">
        {kept.map((s) => (
          <SourceCard key={s.n} source={s} highlighted={highlightedSourceN === s.n} />
        ))}
      </div>

      {discarded.length > 0 && (
        <div className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setDiscardedOpen(!discardedOpen)}
            aria-expanded={discardedOpen}
            className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <ChevronRight className={cn("size-3.5 transition-transform", discardedOpen && "rotate-90")} />
            <span>Discarded by Source Critic ({discarded.length})</span>
          </button>
          {discardedOpen && (
            <div className="mt-2.5 space-y-2">
              {discarded.map((s) => (
                <SourceCard key={s.n} source={s} highlighted={highlightedSourceN === s.n} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
