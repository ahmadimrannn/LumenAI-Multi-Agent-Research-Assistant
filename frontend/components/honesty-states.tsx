"use client"
import { AlertTriangle, XCircle } from "lucide-react"
import { useSession } from "next-auth/react"
import type { Turn } from "@/lib/types"
import { retryTurn } from "@/lib/chat-actions"
import { Button } from "@/components/ui/button"

export function HonestyStates({ turn, showSections = true }: { turn: Turn; showSections?: boolean }) {
  const { data: session } = useSession()
  const userId = session?.user?.id ?? ""
  const st = turn.state
  if (!st) return null

  const hasBanners = st.extractionFailed || st.degraded || st.conflictAnalysisFailed
  const hasSections = showSections && (st.conflicts.length > 0 || st.missingInfo.length > 0)
  if (!hasBanners && !hasSections) return null

  return (
    <div className="space-y-3 mb-4">
      {st.extractionFailed && (
        <div
          role="status"
          className="rounded-lg border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/5 p-3.5 text-xs space-y-2"
        >
          <div className="flex items-center gap-2 font-medium text-[var(--status-danger)]">
            <XCircle className="size-4 shrink-0" />
            <span>Evidence extraction failed</span>
          </div>
          <p className="text-muted-foreground leading-relaxed">
            No usable evidence could be extracted from the search results.
          </p>
          {userId && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs"
              onClick={() => void retryTurn(userId, turn.id)}
            >
              Retry
            </Button>
          )}
        </div>
      )}

      {!st.extractionFailed && st.degraded && (
        <div
          role="status"
          className="rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/5 p-3 text-xs space-y-1"
        >
          <div className="flex items-center gap-2 font-medium text-[var(--status-warning)]">
            <AlertTriangle className="size-4 shrink-0" />
            <span>Limited confidence</span>
          </div>
          <p className="text-foreground/85 leading-relaxed">
            {st.degradedReasons.length > 0
              ? st.degradedReasons.join(" ")
              : "Evidence gathering did not fully meet quality thresholds."}
          </p>
        </div>
      )}

      {st.conflictAnalysisFailed && (
        <div
          role="status"
          className="rounded-lg border border-[var(--status-warning)]/40 bg-[var(--status-warning)]/5 p-3 text-xs flex items-center gap-2 text-[var(--status-warning)] font-medium"
        >
          <AlertTriangle className="size-4 shrink-0" />
          <span>The conflict check did not run</span>
        </div>
      )}

      {showSections && st.conflicts.length > 0 && (
        <section className="space-y-2 pt-1">
          <h3 className="font-heading text-sm font-medium text-foreground">
            Where sources disagree
          </h3>
          <div className="space-y-2">
            {st.conflicts.map((c, idx) => {
              const subject = String(c.subject ?? c.metric ?? `Conflict ${idx + 1}`)
              const desc = String(c.description ?? "")
              const reported = Array.isArray(c.reported_values) ? (c.reported_values as Record<string, unknown>[]) : []
              return (
                <div key={idx} className="rounded-lg border border-border bg-background p-3 text-xs space-y-1.5">
                  <div className="font-medium text-foreground">{subject}</div>
                  {desc && <p className="text-muted-foreground leading-relaxed">{desc}</p>}
                  {reported.length > 0 && (
                    <ul className="space-y-1 pt-1">
                      {reported.map((rv, rIdx) => (
                        <li key={rIdx} className="flex items-baseline gap-2 text-foreground/90">
                          <span className="rounded bg-secondary px-1.5 py-0.2 text-[10px] font-medium tabular-nums">
                            [{String(rv.source_index ?? "?")}]
                          </span>
                          <span>
                            {String(rv.value ?? "")}
                            {rv.date ? ` (${String(rv.date)})` : ""}
                            {rv.context ? ` — ${String(rv.context)}` : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {showSections && st.missingInfo.length > 0 && (
        <section className="space-y-1.5 pt-1">
          <h3 className="font-heading text-sm font-medium text-foreground">Not found</h3>
          <ul className="list-disc pl-5 space-y-1 text-xs text-muted-foreground">
            {st.missingInfo.map((m, idx) => (
              <li key={idx}>{m}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
