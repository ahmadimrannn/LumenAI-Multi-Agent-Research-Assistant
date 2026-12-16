"use client"
import { useState } from "react"
import { Check, Copy, Download, RefreshCw } from "lucide-react"
import type { Turn } from "@/lib/types"
import { retryTurn, sendMessage } from "@/lib/chat-actions"
import { useChatStore } from "@/store/chat-store"
import { exportReportMarkdown } from "@/components/report-canvas"
import { Button } from "@/components/ui/button"

function buildFollowUps(turn: Turn): string[] {
  const st = turn.state
  if (!st) return []
  const suggestions: string[] = []
  for (const m of st.missingInfo ?? []) {
    if (suggestions.length >= 3) break
    const clean = m.trim()
    if (clean) suggestions.push(`Investigate: ${clean}`)
  }
  for (const c of st.conflicts ?? []) {
    if (suggestions.length >= 3) break
    const subj = String(c.subject ?? c.metric ?? "").trim()
    if (subj) suggestions.push(`Resolve conflicting claims about ${subj}`)
  }
  return suggestions.slice(0, 3)
}

export function TurnActions({ turn, userId }: { turn: Turn; userId: string }) {
  const [copied, setCopied] = useState(false)
  const [confirmRegen, setConfirmRegen] = useState(false)
  const activeStreams = useChatStore((s) => s.activeStreams)
  const usage = useChatStore((s) => s.usage)

  const isBusy = activeStreams > 0
  const isLimitReached = Boolean(usage && usage.remaining === 0)
  const followUps = buildFollowUps(turn)

  const handleCopy = () => {
    void navigator.clipboard?.writeText(turn.response || "")
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="space-y-3 pt-1">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground" onClick={handleCopy}>
          {copied ? <Check className="size-3.5 mr-1" /> : <Copy className="size-3.5 mr-1" />}
          {copied ? "Copied" : "Copy report"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground"
          onClick={() => exportReportMarkdown(turn)}
        >
          <Download className="size-3.5 mr-1" />
          Export Markdown
        </Button>
        {userId && !confirmRegen && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy || isLimitReached}
            className="h-7 px-2 text-xs text-muted-foreground"
            onClick={() => setConfirmRegen(true)}
          >
            <RefreshCw className="size-3.5 mr-1" />
            Regenerate
          </Button>
        )}
        {confirmRegen && (
          <span className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 text-xs">
            <span className="text-muted-foreground">Uses 1 of today&apos;s queries.</span>
            <button
              type="button"
              onClick={() => {
                setConfirmRegen(false)
                void retryTurn(userId, turn.id)
              }}
              className="font-medium text-primary hover:underline"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => setConfirmRegen(false)}
              className="text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </span>
        )}
      </div>

      {userId && followUps.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {followUps.map((q) => (
            <button
              key={q}
              type="button"
              disabled={isBusy || isLimitReached}
              onClick={() => void sendMessage(q, userId)}
              className="rounded-full border border-border bg-card px-3 py-1 text-xs text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
