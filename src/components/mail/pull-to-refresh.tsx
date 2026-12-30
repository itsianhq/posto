import { useEffect, useRef, useState } from "react"
import { RefreshIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import { Spinner } from "@/components/ui/spinner"

const TRIGGER = 56
const MAX = 88

/** A scroll area that refreshes when pulled down from the top by touch. */
export function PullToRefresh({
  onRefresh,
  className,
  children,
}: {
  onRefresh: () => Promise<unknown>
  className?: string
  children: React.ReactNode
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const indicator = useRef<HTMLDivElement>(null)
  const refresh = useRef(onRefresh)
  refresh.current = onRefresh
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    let start: { x: number; y: number } | null = null
    let pulled = 0
    let busy = false

    const show = (height: number, animate: boolean) => {
      const box = indicator.current
      if (!box) return
      box.style.transition = animate ? "height 200ms ease-out" : "none"
      box.style.height = `${height}px`
      box.style.setProperty("--pull", String(Math.min(1, height / TRIGGER)))
    }
    const onStart = (e: TouchEvent) => {
      const touch = e.touches[0]
      start = !busy && e.touches.length === 1 && el.scrollTop <= 0 ? { x: touch.clientX, y: touch.clientY } : null
      pulled = 0
    }
    const onMove = (e: TouchEvent) => {
      if (!start) return
      const touch = e.touches[0]
      const dy = touch.clientY - start.y
      // Sideways is a row swipe, and upward is ordinary scrolling.
      if (pulled === 0 && (dy < 0 || Math.abs(touch.clientX - start.x) > dy)) {
        if (Math.abs(dy) > 6 || Math.abs(touch.clientX - start.x) > 6) start = null
        return
      }
      pulled = Math.min(MAX, Math.max(0, dy * 0.45))
      show(pulled, false)
    }
    const onEnd = async () => {
      if (!start) return
      start = null
      if (pulled < TRIGGER) return show(0, true)
      busy = true
      setRefreshing(true)
      show(TRIGGER, true)
      try {
        // Long enough to register that something happened.
        await Promise.all([refresh.current(), new Promise((r) => setTimeout(r, 400))])
      } finally {
        busy = false
        setRefreshing(false)
        show(0, true)
      }
    }
    el.addEventListener("touchstart", onStart, { passive: true })
    el.addEventListener("touchmove", onMove, { passive: true })
    el.addEventListener("touchend", onEnd)
    el.addEventListener("touchcancel", onEnd)
    return () => {
      el.removeEventListener("touchstart", onStart)
      el.removeEventListener("touchmove", onMove)
      el.removeEventListener("touchend", onEnd)
      el.removeEventListener("touchcancel", onEnd)
    }
  }, [])

  return (
    <div ref={scroller} className={cn("min-h-0 flex-1 overflow-y-auto overscroll-y-none", className)}>
      <div
        ref={indicator}
        aria-hidden={!refreshing}
        className="flex h-0 items-center justify-center overflow-hidden text-muted-foreground"
      >
        {refreshing ? (
          <Spinner />
        ) : (
          <HugeiconsIcon icon={RefreshIcon} strokeWidth={2} className="size-5 rotate-[calc(var(--pull,0)*270deg)] opacity-(--pull)" />
        )}
      </div>
      {children}
    </div>
  )
}
