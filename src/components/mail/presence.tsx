import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react"
import type { PresenceEntry, PresenceSnapshot, PresenceState } from "@/server/realtime/mailbox-presence"

type Report = (threadId: string | null, state: PresenceState) => void

type PresenceValue = { others: PresenceEntry[]; report: Report }

const PresenceContext = createContext<PresenceValue>({ others: [], report: () => {} })

/**
 * Connects to the mailbox's presence room while it's open, so teammates can see who is
 * reading or replying to each conversation. Only used for shared inboxes.
 */
export function PresenceProvider({
  mailboxId,
  userId,
  enabled,
  children,
}: {
  mailboxId: string
  userId: string
  enabled: boolean
  children: React.ReactNode
}) {
  const [entries, setEntries] = useState<PresenceEntry[]>([])
  const socket = useRef<WebSocket | null>(null)
  const current = useRef<{ threadId: string | null; state: PresenceState }>({ threadId: null, state: "viewing" })

  useEffect(() => {
    if (!enabled) {
      setEntries([])
      return
    }
    let stopped = false
    let retry = 0
    let ws: WebSocket | null = null
    let pingTimer: ReturnType<typeof setInterval> | undefined
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined

    function connect() {
      const proto = location.protocol === "https:" ? "wss:" : "ws:"
      ws = new WebSocket(`${proto}//${location.host}/api/presence?mailboxId=${encodeURIComponent(mailboxId)}`)
      socket.current = ws
      ws.onopen = () => {
        retry = 0
        if (current.current.threadId) ws?.send(JSON.stringify(current.current))
        pingTimer = setInterval(() => ws?.send("ping"), 30_000)
      }
      ws.onmessage = (e) => {
        if (e.data === "pong") return
        try {
          const msg = JSON.parse(String(e.data)) as Partial<PresenceSnapshot>
          if (msg.entries) setEntries(msg.entries)
        } catch {
          // ignore malformed frames
        }
      }
      ws.onclose = () => {
        clearInterval(pingTimer)
        if (socket.current === ws) socket.current = null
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
      ws?.close()
      socket.current = null
      setEntries([])
    }
  }, [mailboxId, enabled])

  const report = useCallback<Report>((threadId, state) => {
    const prev = current.current
    if (prev.threadId === threadId && prev.state === state) return
    current.current = { threadId, state }
    const ws = socket.current
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(current.current))
  }, [])

  const value = useMemo(
    () => ({ others: entries.filter((e) => e.userId !== userId), report }),
    [entries, userId, report],
  )
  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>
}

/** Teammates on a conversation, one entry per person, with replying winning over viewing. */
function byPerson(entries: PresenceEntry[]) {
  const people = new Map<string, PresenceEntry>()
  for (const e of entries) {
    const prev = people.get(e.userId)
    if (!prev || (e.state === "replying" && prev.state !== "replying")) people.set(e.userId, e)
  }
  return [...people.values()].sort((a, b) => a.since - b.since)
}

export function useThreadPresence(threadId: string) {
  const { others } = useContext(PresenceContext)
  return useMemo(() => byPerson(others.filter((e) => e.threadId === threadId)), [others, threadId])
}

/** Map of threadId to the teammates on it, for the list. */
export function usePresenceByThread() {
  const { others } = useContext(PresenceContext)
  return useMemo(() => {
    const map = new Map<string, PresenceEntry[]>()
    for (const e of others) map.set(e.threadId, [...(map.get(e.threadId) ?? []), e])
    for (const [k, v] of map) map.set(k, byPerson(v))
    return map
  }, [others])
}

/** Tells teammates what this tab is doing with a conversation while it's mounted. */
export function useReportPresence(threadId: string, state: PresenceState) {
  const { report } = useContext(PresenceContext)
  useEffect(() => {
    report(threadId, state)
  }, [report, threadId, state])
  useEffect(() => () => report(null, "viewing"), [report])
}

export function presenceSentence(people: PresenceEntry[]) {
  const replying = people.filter((p) => p.state === "replying").map((p) => p.name)
  const viewing = people.filter((p) => p.state !== "replying").map((p) => p.name)
  const list = (names: string[]) =>
    names.length <= 2 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`
  if (replying.length) return `${list(replying)} ${replying.length > 1 ? "are" : "is"} replying`
  if (viewing.length) return `${list(viewing)} ${viewing.length > 1 ? "are" : "is"} viewing`
  return null
}
