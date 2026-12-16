"use client"
import { useRef, useEffect } from "react"
import type { Turn } from "@/lib/types"
import { useChatStore } from "@/store/chat-store"
import { TurnView } from "@/components/turn-view"
import { Composer } from "@/components/composer"
import { ReportCanvas } from "@/components/report-canvas"

interface ThreadProps {
  turns: Turn[]
}

export function Thread({ turns }: ThreadProps) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const isNearBottomRef = useRef(true)
  const canvasTurnId = useChatStore((s) => s.canvasTurnId)
  const closeCanvas = useChatStore((s) => s.closeCanvas)
  const canvasTurn = canvasTurnId ? turns.find((t) => t.id === canvasTurnId) : undefined

  const handleScroll = () => {
    if (!scrollRef.current) return
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current
    isNearBottomRef.current = scrollHeight - scrollTop - clientHeight <= 120
  }

  useEffect(() => {
    if (isNearBottomRef.current && scrollRef.current) {
      scrollRef.current.scrollTo({
        top: scrollRef.current.scrollHeight,
        behavior: "smooth",
      })
    }
  }, [turns.length])

  const hasTurns = turns.length > 0

  return (
    <div className="flex flex-1 min-h-0 h-full w-full overflow-hidden">
      <div className="flex flex-1 flex-col min-w-0 h-full overflow-hidden relative">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto px-4 pt-6 pb-4"
        >
          <div className="mx-auto w-full max-w-[720px] flex flex-col gap-10">
            {hasTurns ? (
              turns.map((turn) => <TurnView key={turn.id} turn={turn} />)
            ) : (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <p className="text-sm text-muted-foreground max-w-md leading-relaxed">
                  Earlier messages in this conversation are not available on this device. You can still continue it.
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="w-full shrink-0 border-t border-border/60 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] bg-background">
          <div className="mx-auto w-full max-w-[720px]">
            <Composer isDocked={true} />
          </div>
        </div>
      </div>

      {canvasTurn && <ReportCanvas turn={canvasTurn} />}
    </div>
  )
}
