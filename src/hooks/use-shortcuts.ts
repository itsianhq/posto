import { useEffect, useRef } from "react"

/**
 * Single-key mail shortcuts (Gmail style). Keys are `KeyboardEvent.key` values, so
 * "U" means Shift+U and "#" is whatever the layout types as "#". Two-key sequences are
 * written with a space, like "g i". A handler may return `false` to pass the key on.
 */
export type ShortcutMap = Partial<Record<string, (e: KeyboardEvent) => boolean | void>>

type Entry = { map: { current: ShortcutMap }; priority: number; order: number }

const registry = new Set<Entry>()
let counter = 0
let pending: string | null = null
let pendingTimer: ReturnType<typeof setTimeout> | undefined
let listening = false

function ignoreTarget(target: EventTarget | null, key: string) {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return true
  if (target.closest('[role="menu"], [role="listbox"], [role="dialog"], [role="alertdialog"], [data-shortcuts="off"]'))
    return true
  // Let Enter and Space activate whatever is focused.
  if ((key === "Enter" || key === " ") && target.closest('button, a, [role="button"], [role="checkbox"]')) return true
  return false
}

function ordered() {
  return [...registry].sort((a, b) => b.priority - a.priority || b.order - a.order)
}

function run(key: string, e: KeyboardEvent) {
  for (const entry of ordered()) {
    const fn = entry.map.current[key]
    if (fn && fn(e) !== false) return true
  }
  return false
}

function onKeyDown(e: KeyboardEvent) {
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return
  if (ignoreTarget(e.target, e.key)) return
  if (e.key === "Shift") return

  if (pending) {
    const combo = `${pending} ${e.key}`
    pending = null
    clearTimeout(pendingTimer)
    if (run(combo, e)) e.preventDefault()
    return
  }

  const prefix = `${e.key} `
  if (ordered().some((entry) => Object.keys(entry.map.current).some((k) => k.startsWith(prefix)))) {
    pending = e.key
    pendingTimer = setTimeout(() => (pending = null), 1500)
    e.preventDefault()
    return
  }

  if (run(e.key, e)) e.preventDefault()
}

export function useShortcuts(map: ShortcutMap, options: { enabled?: boolean; priority?: number } = {}) {
  const { enabled = true, priority = 0 } = options
  const ref = useRef(map)
  ref.current = map

  useEffect(() => {
    if (!enabled) return
    if (!listening) {
      window.addEventListener("keydown", onKeyDown)
      listening = true
    }
    const entry: Entry = { map: ref, priority, order: counter++ }
    registry.add(entry)
    return () => {
      registry.delete(entry)
    }
  }, [enabled, priority])
}

/** Shown in the `?` dialog and in tooltips. */
export const SHORTCUT_GROUPS: Array<{ title: string; items: Array<{ keys: string[]; label: string; sharedOnly?: boolean }> }> = [
  {
    title: "Navigation",
    items: [
      { keys: ["j"], label: "Next conversation" },
      { keys: ["k"], label: "Previous conversation" },
      { keys: ["o"], label: "Open conversation" },
      { keys: ["u"], label: "Back to the list" },
      { keys: ["/"], label: "Search" },
      { keys: ["g", "i"], label: "Go to Inbox" },
      { keys: ["g", "s"], label: "Go to Starred" },
      { keys: ["g", "m"], label: "Go to Assigned to me", sharedOnly: true },
      { keys: ["g", "d"], label: "Go to Drafts" },
      { keys: ["g", "t"], label: "Go to Sent" },
      { keys: ["g", "e"], label: "Go to Archive" },
      { keys: ["?"], label: "Show keyboard shortcuts" },
    ],
  },
  {
    title: "Actions",
    items: [
      { keys: ["c"], label: "Compose" },
      { keys: ["r"], label: "Reply" },
      { keys: ["a"], label: "Reply all" },
      { keys: ["f"], label: "Forward" },
      { keys: ["e"], label: "Archive" },
      { keys: ["#"], label: "Move to trash" },
      { keys: ["!"], label: "Report spam" },
      { keys: ["s"], label: "Star or unstar" },
      { keys: ["l"], label: "Label" },
      { keys: ["Shift", "U"], label: "Mark as unread" },
      { keys: ["Shift", "I"], label: "Mark as read" },
      { keys: ["x"], label: "Select conversation" },
      { keys: ["*", "a"], label: "Select all" },
      { keys: ["*", "n"], label: "Select none" },
    ],
  },
  {
    title: "Shared inboxes",
    items: [
      { keys: ["n"], label: "Add an internal note", sharedOnly: true },
      { keys: ["Shift", "A"], label: "Assign to me or unassign", sharedOnly: true },
      { keys: ["Shift", "C"], label: "Close or reopen", sharedOnly: true },
    ],
  },
]
