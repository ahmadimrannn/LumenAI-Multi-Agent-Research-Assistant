"use client"
import { useEffect, useRef, useState } from "react"
import { useChatStore } from "@/store/chat-store"
import { replayFixtureEvents, type RawAguiEvent } from "@/lib/agui/replay"
import { ChatShell } from "@/components/chat-shell"
import { Button } from "@/components/ui/button"

export interface FixtureBundle {
  name: string
  events: RawAguiEvent[]
}

export function DevPreviewClient({ fixtures }: { fixtures: FixtureBundle[] }) {
  const [selected, setSelected] = useState(fixtures[0]?.name ?? "")
  const [speed, setSpeed] = useState<number>(0)
  const [replaying, setReplaying] = useState(false)
  const abortRef = useRef<AbortController | null>(null)

  const runReplay = async (name: string, delayMs: number) => {
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const fx = fixtures.find((f) => f.name === name)
    if (!fx) return
    const store = useChatStore.getState()
    store.resetInMemory()
    useChatStore.setState({ hydrated: true })
    setReplaying(true)
    try {
      await replayFixtureEvents(`preview-${name}`, `Preview: ${name}`, fx.events, delayMs, ctrl.signal)
    } finally {
      if (!ctrl.signal.aborted) setReplaying(false)
    }
  }

  useEffect(() => {
    if (selected) void runReplay(selected, speed)
    return () => abortRef.current?.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex flex-col h-dvh w-full overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-muted/60 px-3 py-1.5 text-xs shrink-0">
        <span className="font-medium text-foreground">Dev Preview</span>
        <select
          aria-label="Fixture scenario"
          value={selected}
          onChange={(e) => {
            setSelected(e.target.value)
            void runReplay(e.target.value, speed)
          }}
          className="rounded border border-border bg-background px-2 py-1 text-xs"
        >
          {fixtures.map((f) => (
            <option key={f.name} value={f.name}>
              {f.name}
            </option>
          ))}
        </select>
        <select
          aria-label="Replay speed"
          value={String(speed)}
          onChange={(e) => setSpeed(Number(e.target.value))}
          className="rounded border border-border bg-background px-2 py-1 text-xs"
        >
          <option value="0">Instant (0ms)</option>
          <option value="15">Fast (15ms)</option>
          <option value="50">Normal (50ms)</option>
        </select>
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={() => void runReplay(selected, speed)}>
          {replaying ? "Replaying..." : "Replay"}
        </Button>
      </div>
      <div className="flex-1 min-h-0 overflow-hidden">
        <ChatShell previewMode={true} />
      </div>
    </div>
  )
}
