import { getRunOutcome, type AgentSubscriber } from "@ag-ui/client"
import type { LumenActivity, LumenAgentState, Turn } from "@/lib/types"
import { useChatStore } from "@/store/chat-store"

interface SubscriberOpts {
  getKey: () => string
  turnId: string
  onFinished?: () => void
}

function applyAgentStateToTurn(state: LumenAgentState): Partial<Turn> {
  const patch: Partial<Turn> = {
    state,
    pipeline: state.pipeline,
    sources: state.sources,
    degraded: state.degraded,
    cached: state.cached,
    cachedAt: state.cachedAt ?? undefined,
    terminationReason: state.terminationReason || undefined,
    requiresExternalResearch: state.route === "research" ? true : state.route ? false : undefined,
    knowledgeSource: state.route === "research" ? "external_research" : state.route ? "internal_knowledge" : undefined,
  }
  if (state.findings) {
    patch.response = state.findings
  }
  return patch
}

export function createLumenSubscriber({ getKey, turnId, onFinished }: SubscriberOpts): AgentSubscriber {
  const store = () => useChatStore.getState()
  let pendingDelta = ""
  let rafId: number | null = null

  const flushDelta = () => {
    if (rafId !== null && typeof cancelAnimationFrame !== "undefined") {
      cancelAnimationFrame(rafId)
      rafId = null
    }
    if (pendingDelta) {
      const toFlush = pendingDelta
      pendingDelta = ""
      store().appendResponseDelta(getKey(), turnId, toFlush)
    }
  }

  return {
    onStepStartedEvent: ({ event }) => {
      store().addProgressStep(getKey(), turnId, event.stepName)
    },

    onTextMessageStartEvent: () => {
      const key = getKey()
      const turn = store().turnsBySession[key]?.find((t) => t.id === turnId)
      if (turn?.state?.route === "research") {
        store().openCanvas(turnId, "report")
      }
    },

    onTextMessageContentEvent: ({ event }) => {
      pendingDelta += event.delta
      if (typeof requestAnimationFrame === "undefined") {
        flushDelta()
        return
      }
      if (rafId === null) {
        rafId = requestAnimationFrame(() => {
          rafId = null
          flushDelta()
        })
      }
    },

    onTextMessageEndEvent: () => {
      flushDelta()
    },

    onActivitySnapshotEvent: ({ event }) => {
      if (event.activityType === "lumen_progress" && event.content && typeof event.content === "object") {
        const c = event.content as Record<string, unknown>
        const activity: LumenActivity = {
          node: String(c.node ?? ""),
          label: String(c.label ?? ""),
          current: typeof c.current === "number" ? c.current : undefined,
          total: typeof c.total === "number" ? c.total : undefined,
        }
        store().updateTurn(getKey(), turnId, { activity })
      }
    },

    onStateSnapshotEvent: ({ event }) => {
      if (event.snapshot && typeof event.snapshot === "object") {
        store().updateTurn(getKey(), turnId, applyAgentStateToTurn(event.snapshot as LumenAgentState))
      }
    },

    onStateDeltaEvent: ({ state }) => {
      if (state && typeof state === "object") {
        store().updateTurn(getKey(), turnId, applyAgentStateToTurn(state as LumenAgentState))
      }
    },

    onRunFinishedEvent: ({ event, state }) => {
      flushDelta()
      const key = getKey()
      if (state && typeof state === "object") {
        store().updateTurn(key, turnId, applyAgentStateToTurn(state as LumenAgentState))
      }
      const outcome = getRunOutcome(event)
      if (outcome?.type === "interrupt" && outcome.interrupts.length > 0) {
        const intr = outcome.interrupts[0]
        store().updateTurn(key, turnId, {
          status: "interrupted",
          interrupt: intr,
          errorMessage: undefined,
        })
      } else {
        const turn = store().turnsBySession[key]?.find((t) => t.id === turnId)
        const response = (turn?.response ?? "").trim()
        if (!response && turn?.terminationReason) {
          store().updateTurn(key, turnId, {
            status: "terminated",
            interrupt: undefined,
            errorMessage: undefined,
          })
        } else {
          store().updateTurn(key, turnId, {
            status: "completed",
            interrupt: undefined,
            errorMessage: undefined,
          })
        }
      }
      onFinished?.()
    },

    onRunErrorEvent: ({ event }) => {
      flushDelta()
      store().updateTurn(getKey(), turnId, {
        status: "error",
        errorMessage: event.message || "Something went wrong.",
      })
      onFinished?.()
    },
  }
}
