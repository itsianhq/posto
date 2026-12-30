import { useEffect, useRef } from "react"

type Side = "left" | "right"
type Gesture = { x: number; y: number; pointerId: number; mode: "waiting" | "swiping" }

const SLOP = 10
const LONG_PRESS_MS = 450

function buzz() {
  // iOS has no vibration API; there the color change is the only cue.
  if ("vibrate" in navigator) navigator.vibrate(10)
}

/**
 * Touch gestures for a list row: swipe either way to run an action, hold to select.
 * The row moves by writing styles directly, so dragging never re-renders the list.
 * The row gets data-swipe (direction) and data-armed (far enough to act) for styling.
 */
export function useRowGestures({
  onSwipe,
  onLongPress,
}: {
  /** Leave a side out to keep the row from moving that way. */
  onSwipe: Partial<Record<Side, () => Promise<unknown>>>
  onLongPress: () => void
}) {
  const row = useRef<HTMLLIElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const gesture = useRef<Gesture | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  // A swipe or hold ends in a click, which must not open the conversation.
  const swallowClick = useRef(false)
  const touching = useRef(false)

  useEffect(() => () => clearTimeout(timer.current), [])

  function move(x: number, animate: boolean) {
    const el = content.current
    if (!el || !row.current) return
    el.style.transition = animate ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)" : "none"
    el.style.transform = x ? `translateX(${x}px)` : ""
    if (x) row.current.dataset.swipe = x > 0 ? "right" : "left"
  }

  function settle() {
    move(0, true)
    delete row.current?.dataset.armed
    setTimeout(() => {
      if (!gesture.current) delete row.current?.dataset.swipe
    }, 220)
  }

  function onPointerDown(e: React.PointerEvent) {
    swallowClick.current = false
    touching.current = e.pointerType !== "mouse"
    if (!touching.current || !e.isPrimary) return
    gesture.current = { x: e.clientX, y: e.clientY, pointerId: e.pointerId, mode: "waiting" }
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      if (gesture.current?.mode !== "waiting") return
      gesture.current = null
      swallowClick.current = true
      buzz()
      onLongPress()
    }, LONG_PRESS_MS)
  }

  function onPointerMove(e: React.PointerEvent) {
    const g = gesture.current
    if (!g || g.pointerId !== e.pointerId || !row.current) return
    const dx = e.clientX - g.x
    const dy = e.clientY - g.y
    if (g.mode === "waiting") {
      if (Math.abs(dy) > SLOP && Math.abs(dy) >= Math.abs(dx)) return cancel()
      if (Math.abs(dx) <= SLOP) return
      clearTimeout(timer.current)
      if (!onSwipe[dx > 0 ? "right" : "left"]) return cancel()
      g.mode = "swiping"
      swallowClick.current = true
      try {
        row.current.setPointerCapture(e.pointerId)
      } catch {
        // The finger already lifted.
      }
    }
    const side: Side = dx > 0 ? "right" : "left"
    if (!onSwipe[side]) return move(0, false)
    move(dx, false)
    const armed = Math.abs(dx) > row.current.offsetWidth * 0.3
    if (armed !== "armed" in row.current.dataset) {
      if (armed) {
        row.current.dataset.armed = ""
        buzz()
      } else delete row.current.dataset.armed
    }
  }

  function cancel() {
    clearTimeout(timer.current)
    if (gesture.current?.mode === "swiping") settle()
    gesture.current = null
  }

  function onPointerUp(e: React.PointerEvent) {
    clearTimeout(timer.current)
    const g = gesture.current
    gesture.current = null
    if (g?.mode !== "swiping" || !row.current) return
    const side: Side = e.clientX > g.x ? "right" : "left"
    const action = onSwipe[side]
    if (!("armed" in row.current.dataset) || !action) return settle()
    move(side === "right" ? row.current.offsetWidth : -row.current.offsetWidth, true)
    // The row usually leaves the list. If it stays (undone, declined, failed), bring it back.
    void action().finally(settle)
  }

  return {
    row,
    content,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel: cancel,
      onClickCapture: (e: React.MouseEvent) => {
        if (!swallowClick.current) return
        swallowClick.current = false
        e.preventDefault()
        e.stopPropagation()
      },
      // Holding a link would otherwise open the browser's own menu over ours.
      onContextMenu: (e: React.MouseEvent) => {
        if (touching.current) e.preventDefault()
      },
    },
  }
}
