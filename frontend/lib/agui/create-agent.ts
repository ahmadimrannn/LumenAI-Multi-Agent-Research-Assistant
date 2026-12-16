import { HttpAgent, type HttpAgentFetchFn } from "@ag-ui/client"
import { apiBase, readUsageHeaders } from "@/lib/api"
import { useChatStore } from "@/store/chat-store"

export class HttpStatusError extends Error {
  constructor(
    public status: number,
    public body: unknown,
    message: string,
  ) {
    super(message)
    this.name = "HttpStatusError"
  }
}

export function createAgent(threadId: string, token: string): HttpAgent {
  const url = `${apiBase()}/agent`

  const customFetch: HttpAgentFetchFn = async (input, init) => {
    const res = await fetch(input, init)
    const usage = readUsageHeaders(res)
    if (usage) {
      useChatStore.getState().setUsage(usage)
    }
    if (!res.ok) {
      let body: unknown = null
      try {
        body = await res.json()
      } catch {}
      throw new HttpStatusError(res.status, body, `Request failed with ${res.status}`)
    }
    return res
  }

  return new HttpAgent({
    url,
    threadId,
    headers: {
      Authorization: `Bearer ${token}`,
    },
    fetch: customFetch,
  })
}
