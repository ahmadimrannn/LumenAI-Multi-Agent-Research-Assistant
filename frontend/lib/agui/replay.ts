import { createLumenSubscriber } from "@/lib/agui/subscriber"
import { useChatStore } from "@/store/chat-store"
import type { LumenAgentState } from "@/lib/types"
import type {
  ActivitySnapshotEvent,
  RunErrorEvent,
  RunFinishedEvent,
  RunStartedEvent,
  StateDeltaEvent,
  StateSnapshotEvent,
  StepFinishedEvent,
  StepStartedEvent,
  TextMessageContentEvent,
  TextMessageEndEvent,
  TextMessageStartEvent,
} from "@ag-ui/client"

export type RawAguiEvent = Record<string, unknown> & { type: string }

function applyJsonPatch(obj: Record<string, unknown>, ops: Array<{ op: string; path: string; value?: unknown }>) {
  const next = structuredClone(obj)
  for (const op of ops) {
    const parts = op.path.split("/").filter(Boolean)
    if (parts.length === 0) continue
    let cur: Record<string, unknown> = next
    for (let i = 0; i < parts.length - 1; i++) {
      const k = parts[i]
      if (typeof cur[k] !== "object" || cur[k] === null) cur[k] = {}
      cur = cur[k] as Record<string, unknown>
    }
    const last = parts[parts.length - 1]
    if (op.op === "remove") delete cur[last]
    else cur[last] = op.value
  }
  return next
}

export async function replayFixtureEvents(
  sessionId: string,
  title: string,
  events: RawAguiEvent[],
  delayMs: number,
  signal?: AbortSignal,
): Promise<void> {
  const store = useChatStore.getState()
  const turnId = crypto.randomUUID()

  store.mergeServerSessions([
    {
      id: sessionId,
      title,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ])
  store.setActiveSession(sessionId)
  store.appendTurn(sessionId, {
    id: turnId,
    query: title,
    status: "streaming",
    progressSteps: [],
  })

  const sub = createLumenSubscriber({ getKey: () => sessionId, turnId })
  let state: Record<string, unknown> = {}
  const messages: never[] = []
  const input = { threadId: sessionId, runId: "preview-run", state, messages, tools: [], context: [], forwardedProps: {} }

  for (const ev of events) {
    if (signal?.aborted) return
    switch (ev.type) {
      case "RUN_STARTED":
        await sub.onRunStartedEvent?.({ event: ev as unknown as RunStartedEvent, messages, state, input })
        break
      case "STEP_STARTED":
        await sub.onStepStartedEvent?.({ event: ev as unknown as StepStartedEvent, messages, state, input })
        break
      case "STEP_FINISHED":
        await sub.onStepFinishedEvent?.({ event: ev as unknown as StepFinishedEvent, messages, state, input })
        break
      case "STATE_SNAPSHOT":
        state = structuredClone((ev.snapshot ?? {}) as Record<string, unknown>)
        await sub.onStateSnapshotEvent?.({ event: ev as unknown as StateSnapshotEvent, messages, state: state as unknown as LumenAgentState, input })
        break
      case "STATE_DELTA": {
        const delta = (ev.delta ?? []) as Array<{ op: string; path: string; value?: unknown }>
        state = applyJsonPatch(state, delta)
        await sub.onStateDeltaEvent?.({ event: ev as unknown as StateDeltaEvent, messages, state: state as unknown as LumenAgentState, input })
        break
      }
      case "ACTIVITY_SNAPSHOT":
        await sub.onActivitySnapshotEvent?.({ event: ev as unknown as ActivitySnapshotEvent, messages, state, input })
        break
      case "TEXT_MESSAGE_START":
        await sub.onTextMessageStartEvent?.({ event: ev as unknown as TextMessageStartEvent, messages, state, input })
        break
      case "TEXT_MESSAGE_CONTENT":
        await sub.onTextMessageContentEvent?.({ event: ev as unknown as TextMessageContentEvent, messages, state, input, textMessageBuffer: "" })
        break
      case "TEXT_MESSAGE_END":
        await sub.onTextMessageEndEvent?.({ event: ev as unknown as TextMessageEndEvent, messages, state, input, textMessageBuffer: "" })
        break
      case "RUN_FINISHED":
        await sub.onRunFinishedEvent?.({ event: ev as unknown as RunFinishedEvent, messages, state, input })
        break
      case "RUN_ERROR":
        await sub.onRunErrorEvent?.({ event: ev as unknown as RunErrorEvent, messages, state, input })
        break
    }
    if (delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs))
    }
  }
}
