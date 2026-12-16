import { useChatStore, NEW_CHAT_KEY } from "@/store/chat-store"
import {
  fetchSessions,
  fetchUsage,
  getBackendToken,
  AuthRequiredError,
  TokenError,
  NetworkError,
} from "@/lib/api"
import { createAgent, createLumenSubscriber, HttpStatusError } from "@/lib/agui"
import type { LumenInterruptPayload, Turn } from "@/lib/types"

export const PENDING_KEY = "lumen:pending-query"

type Run =
  | { kind: "research"; query: string; threadId: string | null }
  | { kind: "resume"; threadId: string; interruptId: string; action: "approve" | "reject" | "edit"; editedQuery?: string }

const store = () => useChatStore.getState()

async function runTurn(userId: string, sessionKey: string, turnId: string, run: Run, firstQuery: string) {
  let key = sessionKey
  let aborted = false
  let finished = false

  const fail = (message: string) => {
    if (run.kind === "resume") store().updateTurn(key, turnId, { status: "interrupted", errorMessage: message })
    else store().updateTurn(key, turnId, { status: "error", errorMessage: message })
  }

  try {
    const token = await getBackendToken(userId, true)
    const threadId = run.kind === "research" ? (run.threadId ?? crypto.randomUUID()) : run.threadId
    if (run.kind === "research" && key === NEW_CHAT_KEY) {
      store().adoptThread(threadId, firstQuery)
      key = threadId
    }

    const agent = createAgent(threadId, token)
    store().registerController(turnId, () => {
      aborted = true
      agent.abortRun()
    })

    if (run.kind === "research") {
      agent.setMessages([
        {
          id: crypto.randomUUID(),
          role: "user",
          content: run.query,
        },
      ])
    }

    const subscriber = createLumenSubscriber({
      getKey: () => key,
      turnId,
      onFinished: () => {
        finished = true
      },
    })

    if (run.kind === "resume") {
      const resumeEntry =
        run.action === "reject"
          ? { interruptId: run.interruptId, status: "cancelled" as const }
          : {
              interruptId: run.interruptId,
              status: "resolved" as const,
              payload: {
                action: run.action,
                ...(run.action === "edit" ? { editedQuery: run.editedQuery } : {}),
              },
            }
      await agent.runAgent({ resume: [resumeEntry] }, subscriber)
    } else {
      await agent.runAgent({}, subscriber)
    }

    if (!finished && !aborted) {
      fail("The connection closed before the answer finished.")
    }
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      if (run.kind === "research") sessionStorage.setItem(PENDING_KEY, run.query)
      store().setSignInOpen(true)
      fail("Sign in to continue.")
    } else if (aborted || (err instanceof Error && err.name === "AbortError")) {
      if (run.kind === "resume") store().updateTurn(key, turnId, { status: "interrupted", errorMessage: "Stopped." })
      else store().updateTurn(key, turnId, { status: "stopped" })
    } else if (err instanceof HttpStatusError) {
      if (err.status === 401) {
        if (run.kind === "research") sessionStorage.setItem(PENDING_KEY, run.query)
        store().setSignInOpen(true)
        fail("Your session expired. Sign in again.")
      } else if (err.status === 403) {
        fail("This conversation is not available to your account.")
      } else if (err.status === 409) {
        store().updateTurn(key, turnId, {
          status: "terminated",
          terminationReason: "This approval request was already resolved.",
          interrupt: undefined,
          errorMessage: undefined,
        })
      } else if (err.status === 429) {
        let code: "daily_limit_reached" | "service_busy" = "daily_limit_reached"
        let msg = "Daily limit reached."
        const b = err.body as { detail?: { code?: string; limit?: number; resetsAt?: string } } | null
        if (b?.detail && typeof b.detail === "object") {
          const detail = b.detail
          if (detail.code === "service_busy" || detail.code === "daily_limit_reached") {
            code = detail.code
          }
          if (code === "daily_limit_reached" && detail.limit && detail.resetsAt) {
            store().setUsage({
              limit: detail.limit,
              used: detail.limit,
              remaining: 0,
              resetsAt: detail.resetsAt,
            })
            msg = `You have used all ${detail.limit} research queries for today.`
          } else if (code === "service_busy") {
            msg = "Too many people are using Lumen right now. Try again later."
          }
        }
        store().updateTurn(key, turnId, {
          status: "error",
          errorCode: code,
          errorMessage: msg,
        })
      } else {
        const b = err.body as { detail?: unknown } | null
        const detail = typeof b?.detail === "string" ? b.detail : ""
        fail(detail || "The server could not process this request.")
      }
    } else if (err instanceof TokenError) {
      const details = process.env.NODE_ENV !== "production" ? ` Details: TokenError (status ${err.status ?? "network"})` : ""
      fail(`Could not start a secure session. Reload the page and sign in again.${details}`)
    } else if (err instanceof NetworkError || err instanceof TypeError) {
      fail("Could not reach the server. Check your connection and try again.")
    } else {
      console.error("[lumen] unexpected error", err)
      const details = process.env.NODE_ENV !== "production" && err instanceof Error ? ` Details: ${err.message}` : ""
      fail(`Something unexpected went wrong.${details}`)
    }
  } finally {
    store().releaseController(turnId)
    if (key !== NEW_CHAT_KEY) store().touchSession(key)
    void fetchSessions(userId)
      .then((list) => store().mergeServerSessions(list))
      .catch(() => {})
    void fetchUsage(userId)
      .then((u) => {
        if (u) store().setUsage(u)
      })
      .catch(() => {})
  }
}

export async function sendMessage(query: string, userId: string) {
  const text = query.trim()
  const s = store()
  if (!text || s.activeStreams > 0) return
  const key = s.activeSessionId ?? NEW_CHAT_KEY
  const turn: Turn = { id: crypto.randomUUID(), query: text, status: "streaming", progressSteps: [] }
  s.appendTurn(key, turn)
  await runTurn(userId, key, turn.id, { kind: "research", query: text, threadId: s.activeSessionId }, text)
}

export async function resumeTurn(
  userId: string,
  turnId: string,
  action: "approve" | "reject" | "edit",
  editedQuery?: string,
) {
  const s = store()
  const key = s.activeSessionId
  if (!key || s.activeStreams > 0) return
  const turn = s.turnsBySession[key]?.find((t) => t.id === turnId)
  const intr = turn?.interrupt as LumenInterruptPayload | undefined
  const interruptId = intr?.id ?? ""
  s.updateTurn(key, turnId, {
    status: "streaming",
    errorMessage: undefined,
    approvalDecision: action === "approve" ? "approved" : action === "reject" ? "rejected" : "edited",
    ...(action === "edit" ? { editedQuery } : {}),
  })
  await runTurn(userId, key, turnId, { kind: "resume", threadId: key, interruptId, action, editedQuery }, "")
}

export async function retryTurn(userId: string, turnId: string) {
  const s = store()
  const key = s.activeSessionId ?? NEW_CHAT_KEY
  const turn = s.turnsBySession[key]?.find((t) => t.id === turnId)
  if (!turn || s.activeStreams > 0) return
  s.updateTurn(key, turnId, {
    status: "streaming",
    progressSteps: [],
    errorMessage: undefined,
    response: undefined,
    terminationReason: undefined,
  })
  await runTurn(userId, key, turnId, { kind: "research", query: turn.query, threadId: s.activeSessionId }, turn.query)
}

export function requestSignIn(draft: string) {
  sessionStorage.setItem(PENDING_KEY, draft)
  store().setSignInOpen(true)
}
