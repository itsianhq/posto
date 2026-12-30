import { useSyncExternalStore } from "react"
import { cn } from "cn"
import { formatFullDate, formatListDate } from "@/lib/format"

const never = () => () => {}

/**
 * A date in the reader's timezone and language. The server knows neither, so its page
 * only reserves the space, and the text appears once the browser takes over.
 */
export function LocalTime({
  ms,
  format = "list",
  className,
}: {
  ms: number
  format?: "list" | "full"
  className?: string
}) {
  const inBrowser = useSyncExternalStore(never, () => true, () => false)
  const iso = new Date(ms).toISOString()
  if (!inBrowser) {
    return (
      <time dateTime={iso} className={cn("invisible", className)}>
        {format === "full" ? iso.slice(0, 16) : iso.slice(5, 10)}
      </time>
    )
  }
  return (
    <time dateTime={iso} title={formatFullDate(ms)} className={className}>
      {format === "full" ? formatFullDate(ms) : formatListDate(ms)}
    </time>
  )
}
