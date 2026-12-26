import { createContext, useContext, useRef } from "react"
import { getRouteApi } from "@tanstack/react-router"

const mailRoute = getRouteApi("/mail")

/** The signed-in user plus their mailboxes, with members and labels, from the /mail loader. */
export function useMailData() {
  return mailRoute.useLoaderData()
}

export type MailboxInfo = ReturnType<typeof useMailData>["mailboxes"][number]

export function useMailbox(mailboxId: string) {
  const data = useMailData()
  return { user: data.user, mailbox: data.mailboxes.find((m) => m.id === mailboxId) ?? null }
}

/**
 * The list publishes its thread order here so the reader can move to the next
 * conversation after archiving or deleting the current one.
 */
const ThreadOrderContext = createContext<{ current: string[] }>({ current: [] })

export function ThreadOrderProvider({ children }: { children: React.ReactNode }) {
  const order = useRef<string[]>([])
  return <ThreadOrderContext.Provider value={order}>{children}</ThreadOrderContext.Provider>
}

export function useThreadOrder() {
  return useContext(ThreadOrderContext)
}

/** The conversation to show after `id` leaves the list: the next one down, else the one above. */
export function neighborAfterRemoval(order: string[], id: string) {
  const i = order.indexOf(id)
  if (i < 0) return null
  if (i + 1 < order.length) return order[i + 1]
  return i > 0 ? order[i - 1] : null
}

/** Opens the keyboard shortcut and search operator reference. */
const HelpContext = createContext<() => void>(() => {})
export const HelpProvider = HelpContext.Provider
export function useOpenHelp() {
  return useContext(HelpContext)
}
