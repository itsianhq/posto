import { DurableObject } from "cloudflare:workers"

export type HubEvent =
  | {
      type: "message.new"
      mailboxId: string
      threadId: string
      from: string
      subject: string
      snippet: string
      spam: boolean
    }
  | { type: "thread.updated"; mailboxId: string; threadIds: string[] }
  | { type: "message.status"; mailboxId: string; threadId: string; messageId: string; status: string }
  | { type: "thread.assigned"; mailboxId: string; threadIds: string[]; by: string; subject: string; count: number }

/** One instance per user. Holds that user's open tabs and pushes mail events to them. */
export class UserHub extends DurableObject<Env> {
  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade") !== "websocket") {
      return new Response("expected websocket", { status: 426 })
    }
    const pair = new WebSocketPair()
    const [client, server] = Object.values(pair) as [WebSocket, WebSocket]
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client })
  }

  async notify(event: HubEvent): Promise<number> {
    const sockets = this.ctx.getWebSockets()
    const payload = JSON.stringify(event)
    for (const ws of sockets) {
      try {
        ws.send(payload)
      } catch {
        // closed between getWebSockets() and send()
      }
    }
    return sockets.length
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (message === "ping") ws.send("pong")
  }

  async webSocketClose(ws: WebSocket, code: number) {
    ws.close(code, "closing")
  }
}
