"use client"
import { create } from "zustand"
import { persist, createJSONStorage, type StateStorage } from "zustand/middleware"
import type { Session, Turn, Usage } from "@/lib/types"

export const NEW_CHAT_KEY = "__new__"

let storageUserId: string | null = null
export function setStorageUser(id: string | null) {
  storageUserId = id
}

const userScopedStorage: StateStorage = {
  getItem: (name) => (storageUserId ? localStorage.getItem(`${name}:${storageUserId}`) : null),
  setItem: (name, value) => {
    if (storageUserId) localStorage.setItem(`${name}:${storageUserId}`, value)
  },
  removeItem: (name) => {
    if (storageUserId) localStorage.removeItem(`${name}:${storageUserId}`)
  },
}

const controllers = new Map<string, () => void>()

interface ChatState {
  sessions: Session[]
  turnsBySession: Record<string, Turn[]>
  activeSessionId: string | null
  hydrated: boolean
  signInOpen: boolean
  activeStreams: number
  usage: Usage | null
  canvasTurnId: string | null
  canvasTab: "report" | "sources"
  highlightedSourceN: number | null

  setActiveSession: (id: string | null) => void
  setSignInOpen: (open: boolean) => void
  setUsage: (u: Usage | null) => void
  openCanvas: (turnId: string, tab?: "report" | "sources", highlightN?: number | null) => void
  closeCanvas: () => void
  appendTurn: (key: string, turn: Turn) => void
  updateTurn: (key: string, turnId: string, patch: Partial<Turn>) => void
  appendResponseDelta: (key: string, turnId: string, delta: string) => void
  addProgressStep: (key: string, turnId: string, node: string) => void
  adoptThread: (threadId: string, title: string) => void
  mergeServerSessions: (list: Session[]) => void
  touchSession: (id: string) => void
  renameSessionLocal: (id: string, title: string) => void
  removeSessionLocal: (id: string) => void
  normalizeStaleStreams: () => void
  resetInMemory: () => void
  registerController: (turnId: string, abortFn: () => void) => void
  releaseController: (turnId: string) => void
  abortTurn: (turnId: string) => void
  abortAll: () => void
}

export const useChatStore = create<ChatState>()(
  persist(
    (set) => ({
      sessions: [],
      turnsBySession: {},
      activeSessionId: null,
      hydrated: false,
      signInOpen: false,
      activeStreams: 0,
      usage: null,
      canvasTurnId: null,
      canvasTab: "report",
      highlightedSourceN: null,

      setActiveSession: (id) => set({ activeSessionId: id, canvasTurnId: null, highlightedSourceN: null }),
      setSignInOpen: (open) => set({ signInOpen: open }),
      setUsage: (u) => set({ usage: u }),
      openCanvas: (turnId, tab = "report", highlightN = null) =>
        set({ canvasTurnId: turnId, canvasTab: tab, highlightedSourceN: highlightN }),
      closeCanvas: () => set({ canvasTurnId: null, highlightedSourceN: null }),

      appendTurn: (key, turn) =>
        set((s) => ({
          turnsBySession: {
            ...s.turnsBySession,
            [key]: [...(s.turnsBySession[key] ?? []), turn],
          },
        })),

      updateTurn: (key, turnId, patch) =>
        set((s) => {
          const list = s.turnsBySession[key]
          if (!list) return s
          return {
            turnsBySession: {
              ...s.turnsBySession,
              [key]: list.map((t) => (t.id === turnId ? { ...t, ...patch } : t)),
            },
          }
        }),

      appendResponseDelta: (key, turnId, delta) =>
        set((s) => {
          const list = s.turnsBySession[key]
          if (!list) return s
          return {
            turnsBySession: {
              ...s.turnsBySession,
              [key]: list.map((t) =>
                t.id === turnId ? { ...t, response: (t.response ?? "") + delta } : t,
              ),
            },
          }
        }),

      addProgressStep: (key, turnId, node) =>
        set((s) => {
          const list = s.turnsBySession[key]
          if (!list) return s
          return {
            turnsBySession: {
              ...s.turnsBySession,
              [key]: list.map((t) =>
                t.id === turnId ? { ...t, progressSteps: [...t.progressSteps, node] } : t,
              ),
            },
          }
        }),

      adoptThread: (threadId, title) =>
        set((s) => {
          const moved = s.turnsBySession[NEW_CHAT_KEY] ?? []
          const rest = { ...s.turnsBySession }
          delete rest[NEW_CHAT_KEY]
          const now = new Date().toISOString()
          const exists = s.sessions.some((x) => x.id === threadId)
          return {
            turnsBySession: { ...rest, [threadId]: [...(rest[threadId] ?? []), ...moved] },
            sessions: exists
              ? s.sessions
              : [{ id: threadId, title: title.slice(0, 120), createdAt: now, updatedAt: now }, ...s.sessions],
            activeSessionId: s.activeSessionId === null ? threadId : s.activeSessionId,
          }
        }),

      mergeServerSessions: (list) =>
        set((s) => {
          const byId = new Map(s.sessions.map((x) => [x.id, x]))
          for (const item of list) byId.set(item.id, item)
          const merged = [...byId.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
          return { sessions: merged }
        }),

      touchSession: (id) =>
        set((s) => ({
          sessions: s.sessions
            .map((x) => (x.id === id ? { ...x, updatedAt: new Date().toISOString() } : x))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
        })),

      renameSessionLocal: (id, title) =>
        set((s) => ({
          sessions: s.sessions.map((x) => (x.id === id ? { ...x, title } : x)),
        })),

      removeSessionLocal: (id) =>
        set((s) => {
          const restTurns = { ...s.turnsBySession }
          delete restTurns[id]
          const isCurrent = s.activeSessionId === id
          return {
            sessions: s.sessions.filter((x) => x.id !== id),
            turnsBySession: restTurns,
            activeSessionId: isCurrent ? null : s.activeSessionId,
            canvasTurnId: isCurrent ? null : s.canvasTurnId,
          }
        }),

      normalizeStaleStreams: () =>
        set((s) => {
          const next: Record<string, Turn[]> = {}
          for (const [key, list] of Object.entries(s.turnsBySession)) {
            next[key] = list.map((t) =>
              t.status === "streaming"
                ? {
                    ...t,
                    status: "error" as const,
                    errorMessage: "This answer was cut off when the page closed. Try again.",
                  }
                : t,
            )
          }
          return { turnsBySession: next }
        }),

      resetInMemory: () =>
        set({
          sessions: [],
          turnsBySession: {},
          activeSessionId: null,
          hydrated: false,
          signInOpen: false,
          usage: null,
        }),

      registerController: (turnId, abortFn) => {
        controllers.set(turnId, abortFn)
        set({ activeStreams: controllers.size })
      },
      releaseController: (turnId) => {
        controllers.delete(turnId)
        set({ activeStreams: controllers.size })
      },
      abortTurn: (turnId) => {
        controllers.get(turnId)?.()
      },
      abortAll: () => {
        controllers.forEach((fn) => fn())
        controllers.clear()
        set({ activeStreams: 0 })
      },
    }),
    {
      name: "lumen-chat",
      version: 2,
      migrate: (persistedState: unknown) => {
        const s = (persistedState && typeof persistedState === "object" ? persistedState : {}) as {
          sessions?: Session[]
          turnsBySession?: Record<string, Turn[]>
        }
        const turnsBySession: Record<string, Turn[]> = {}
        for (const [k, list] of Object.entries(s.turnsBySession ?? {})) {
          turnsBySession[k] = Array.isArray(list)
            ? list.map((t) => ({
                ...t,
                progressSteps: Array.isArray(t.progressSteps) ? t.progressSteps : [],
                pipeline: Array.isArray(t.pipeline) ? t.pipeline : undefined,
                sources: Array.isArray(t.sources) ? t.sources : undefined,
              }))
            : []
        }
        return {
          sessions: Array.isArray(s.sessions) ? s.sessions : [],
          turnsBySession,
        }
      },
      storage: createJSONStorage(() => userScopedStorage),
      partialize: (s) => ({ sessions: s.sessions, turnsBySession: s.turnsBySession }),
      skipHydration: true,
    },
  ),
)
