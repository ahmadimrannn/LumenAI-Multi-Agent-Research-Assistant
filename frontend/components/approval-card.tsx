"use client"
import { useEffect, useRef, useState } from "react"
import { Check, X } from "lucide-react"
import type { LumenInterruptPayload, Turn } from "@/lib/types"
import { resumeTurn } from "@/lib/chat-actions"
import { useChatStore } from "@/store/chat-store"
import { Button } from "@/components/ui/button"

interface ApprovalCardProps {
  turn: Turn
  userId: string
}

export function ApprovalCard({ turn, userId }: ApprovalCardProps) {
  const intr = (turn.interrupt ?? {}) as LumenInterruptPayload
  const originalQuery = intr.metadata?.query ?? intr.query ?? turn.query
  const reason = intr.metadata?.classifierReason ?? intr.classifier_reason ?? ""
  const hasEditSchema = Boolean(
    intr.responseSchema?.properties && "editedQuery" in intr.responseSchema.properties,
  )

  const [editText, setEditText] = useState(turn.editedQuery ?? originalQuery)
  const cardRef = useRef<HTMLDivElement>(null)

  const activeStreams = useChatStore((s) => s.activeStreams)
  const usage = useChatStore((s) => s.usage)
  const isBusy = activeStreams > 0
  const isLimitReached = Boolean(usage && usage.remaining === 0)

  useEffect(() => {
    if (turn.status === "interrupted") {
      cardRef.current?.focus()
    }
  }, [turn.status])

  if (turn.status !== "interrupted") {
    if (!turn.approvalDecision) return null
    const label =
      turn.approvalDecision === "approved"
        ? "Approved and run"
        : turn.approvalDecision === "edited"
        ? `Edited to "${turn.editedQuery ?? editText}"`
        : "Rejected"
    return (
      <div className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs text-muted-foreground">
        {turn.approvalDecision === "rejected" ? (
          <X className="size-3.5 text-[var(--status-danger)]" />
        ) : (
          <Check className="size-3.5 text-[var(--status-kept)]" />
        )}
        <span>{label}</span>
      </div>
    )
  }

  const trimmedEdit = editText.trim()
  const isEdited = hasEditSchema && trimmedEdit !== originalQuery.trim() && trimmedEdit.length > 0

  const handleApproveOrEdit = () => {
    if (isBusy) return
    if (isEdited) {
      if (isLimitReached || trimmedEdit.length > 2000) return
      void resumeTurn(userId, turn.id, "edit", trimmedEdit)
    } else {
      void resumeTurn(userId, turn.id, "approve")
    }
  }

  const handleReject = () => {
    if (isBusy) return
    void resumeTurn(userId, turn.id, "reject")
  }

  return (
    <div
      ref={cardRef}
      tabIndex={-1}
      role="region"
      aria-label="Review before running"
      className="w-full rounded-xl border border-border bg-card p-4 space-y-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="space-y-1">
        <h3 className="font-heading font-medium tracking-tight text-base text-foreground">
          Review before running
        </h3>
        {reason && (
          <p className="text-xs text-muted-foreground leading-relaxed">{reason}</p>
        )}
      </div>

      <div className="space-y-1">
        <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
          Query
        </div>
        {hasEditSchema ? (
          <div className="space-y-1.5">
            <textarea
              aria-label="Editable query"
              rows={2}
              value={editText}
              onChange={(e) => setEditText(e.target.value)}
              disabled={isBusy || isLimitReached}
              className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:opacity-60 disabled:cursor-not-allowed"
            />
            <p className="text-[11px] text-muted-foreground">
              {isLimitReached
                ? "Editing is disabled because your daily query limit is reached."
                : "Editing the query uses 1 of today's queries."}
            </p>
          </div>
        ) : (
          <p className="text-sm text-foreground leading-relaxed">{originalQuery}</p>
        )}
      </div>

      {turn.errorMessage && (
        <p className="text-xs text-[var(--status-danger)]">{turn.errorMessage}</p>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          disabled={isBusy || (isEdited && (isLimitReached || trimmedEdit.length > 2000))}
          onClick={handleApproveOrEdit}
        >
          {isEdited ? "Save edit and run" : "Approve and run"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isBusy}
          onClick={handleReject}
        >
          Reject
        </Button>
      </div>
    </div>
  )
}
