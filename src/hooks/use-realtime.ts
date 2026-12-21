import { useEffect, useRef } from "react"

export type RealtimeEvent =
  | { type: "message.new"; mailboxId: string; threadId: string; from: string; subject: string; snippet: string; spam: boolean }
  | { type: "thread.updated"; mailboxId: string; threadIds: string[] }
  | { type: "message.status"; mailboxId: string; threadId: string; messageId: string; status: string }

export function useRealtime(onEvent: (event: RealtimeEvent) => void) {
  const handler = useRef(onEvent)
  handler.current = onEvent

  useEffect(() => {
    let socket: WebSocket | null = null
    let retry = 0
    let stopped = false
    let pingTimer: ReturnType<typeof setInterval> | undefined
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined

    function connect() {
      const proto = location.protocol === "https:" ? "wss:" : "ws:"
      socket = new WebSocket(`${proto}//${location.host}/api/ws`)
      socket.onopen = () => {
        retry = 0
        pingTimer = setInterval(() => socket?.send("ping"), 30_000)
      }
      socket.onmessage = (e) => {
        if (e.data === "pong") return
        try {
          handler.current(JSON.parse(String(e.data)) as RealtimeEvent)
        } catch {
          // ignore malformed frames
        }
      }
      socket.onclose = () => {
        clearInterval(pingTimer)
        if (stopped) return
        retry++
        reconnectTimer = setTimeout(connect, Math.min(30_000, 1000 * 2 ** retry))
      }
    }

    connect()
    return () => {
      stopped = true
      clearInterval(pingTimer)
      clearTimeout(reconnectTimer)
      socket?.close()
    }
  }, [])
}
