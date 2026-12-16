"use client"
import { useState } from "react"
import { useSession } from "next-auth/react"
import type { Turn } from "@/lib/types"
import { retryTurn } from "@/lib/chat-actions"
import { useChatStore } from "@/store/chat-store"
import { LumenMark } from "@/components/lumen-mark"
import { PipelineStrip } from "@/components/pipeline-strip"
import { ReportView } from "@/components/report-view"
import { ApprovalCard } from "@/components/approval-card"
import { TurnActions } from "@/components/turn-actions"
import { Button } from "@/components/ui/button"

interface TurnViewProps {
  turn: Turn
}

export function TurnView({ turn }: TurnViewProps) {
  const { data: session } = useSession()
  const userId = session?.user?.id ?? ""
  const usage = useChatStore((s) => s.usage)
  const [wasCompletedOnMount] = useState(() => turn.status === "completed")

  const isDailyLimit = turn.errorCode === "daily_limit_reached"
  const isServiceBusy = turn.errorCode === "service_busy"

  let localResetTime = "5:00 AM"
  if (usage?.resetsAt) {
    try {
      localResetTime = new Date(usage.resetsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    } catch {}
  }

  const isForbidden = turn.errorMessage?.includes("not available to your account") || false

  const handleRetry = () => {
    if (!userId) return
    void retryTurn(userId, turn.id)
  }

  return (
    <div className="flex flex-col gap-6 w-full">
      {/* User message: full-width plain text with small muted label, no bubble */}
      <div className="flex flex-col gap-1 w-full">
        <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground select-none">
          You
        </span>
        <p className="text-[15px] leading-relaxed text-foreground whitespace-pre-wrap select-text">
          {turn.query}
        </p>
        {turn.editedQuery && (
          <span className="text-xs text-muted-foreground">
            Edited to: {turn.editedQuery}
          </span>
        )}
      </div>

      {/* Assistant turn */}
      <div className="flex flex-col gap-3 w-full">
        <div className="flex items-center gap-2 select-none">
          <LumenMark className="size-4 text-primary shrink-0" />
          <span className="font-heading font-medium tracking-tight text-sm text-foreground">
            Lumen
          </span>
        </div>

        <div className="w-full space-y-4">
          <PipelineStrip turn={turn} />

          {(turn.status === "interrupted" || turn.approvalDecision) && (
            <ApprovalCard turn={turn} userId={userId} />
          )}

          {turn.status === "completed" && (
            <>
              <ReportView turn={turn} shouldAnimate={!wasCompletedOnMount} />
              <TurnActions turn={turn} userId={userId} />
            </>
          )}

          {turn.status === "terminated" && (
            <div className="rounded-lg border border-border bg-card p-4 space-y-1.5">
              <h4 className="font-heading font-medium tracking-tight text-sm text-foreground">
                Stopped before a report
              </h4>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {turn.terminationReason || "The process finished without generating a report."}
              </p>
            </div>
          )}

          {turn.status === "error" && (
            <div className="rounded-lg border border-border bg-card p-4 space-y-2">
              <div className="text-sm font-medium text-foreground">
                {isDailyLimit
                  ? "Daily limit reached"
                  : isServiceBusy
                  ? "Lumen is busy"
                  : "Something went wrong."}
              </div>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {isDailyLimit
                  ? `You have used all ${usage?.limit ?? 10} research queries for today. The limit resets at ${localResetTime}.`
                  : isServiceBusy
                  ? "Too many people are using Lumen right now. Try again later."
                  : turn.errorMessage}
              </p>
              {!isForbidden && !isDailyLimit && (
                <div className="pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 px-2.5 text-xs"
                    onClick={handleRetry}
                  >
                    Try again
                  </Button>
                </div>
              )}
            </div>
          )}

          {turn.status === "stopped" && (
            <div className="flex items-center gap-3">
              <span className="text-sm text-muted-foreground">Stopped.</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 px-2.5 text-xs"
                onClick={handleRetry}
              >
                Try again
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
