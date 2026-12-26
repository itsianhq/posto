import { DurableObject } from "cloudflare:workers"

export const PRESENCE_STATES = ["viewing", "replying"] as const
export type PresenceState = (typeof PRESENCE_STATES)[number]

export type PresenceEntry = {
  connId: string
  userId: string
  name: string
  threadId: string
  state: PresenceState
  since: number
}

/** Sent to every connection whenever anyone's presence changes. */
export type PresenceSnapshot = { type: "presence"; self?: string; entries: PresenceEntry[] }

type Conn = Omit<PresenceEntry, "threadId"> & { threadId: string | null }

/**
 * One instance per mailbox. Each open tab connects while it shows that mailbox and reports
 * which conversation it has open and whether it is replying. State lives in socket
 * attachments, so it survives hibernation without storage writes.
 */
export class MailboxPresence extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 })
    }
    const userId = request.headers.get("x-posto-user-id")
    const name = decodeURIComponent(request.headers.get("x-posto-user-name") ?? "")
    if (!userId) return new Response("missing user", { status: 400 })

    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
    this.ctx.acceptWebSocket(server)
    const conn: Conn = { connId: crypto.randomUUID(), userId, name, threadId: null, state: "viewing", since: Date.now() }
    server.serializeAttachment(conn)
    server.send(JSON.stringify({ type: "presence", self: conn.connId, entries: this.entries() } satisfies PresenceSnapshot))
    return new Response(null, { status: 101, webSocket: client })
  }

  private entries(except?: WebSocket): PresenceEntry[] {
    const out: PresenceEntry[] = []
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue
      const c = ws.deserializeAttachment() as Conn | null
      if (c?.threadId) out.push({ ...c, threadId: c.threadId })
    }
    return out
  }

  private broadcast(except?: WebSocket) {
    const payload = JSON.stringify({ type: "presence", entries: this.entries(except) } satisfies PresenceSnapshot)
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue
      try {
        ws.send(payload)
      } catch {
        // closed between getWebSockets() and send()
      }
    }
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") {
      ws.send("pong")
      return
    }
    if (typeof message !== "string" || message.length > 512) return
    let update: { threadId?: unknown; state?: unknown }
    try {
      update = JSON.parse(message) as typeof update
    } catch {
      return
    }
    const threadId = typeof update.threadId === "string" && update.threadId.length <= 64 ? update.threadId : null
    const state = (PRESENCE_STATES as readonly unknown[]).includes(update.state) ? (update.state as PresenceState) : "viewing"
    const conn = ws.deserializeAttachment() as Conn
    if (conn.threadId === threadId && conn.state === state) return
    ws.serializeAttachment({
      ...conn,
      threadId,
      state,
      since: conn.threadId === threadId ? conn.since : Date.now(),
    } satisfies Conn)
    this.broadcast()
  }

  async webSocketClose(ws: WebSocket, code: number) {
    try {
      ws.close(code, "closing")
    } catch {
      // already closed
    }
    this.broadcast(ws)
  }

  async webSocketError(ws: WebSocket) {
    this.broadcast(ws)
  }
}
