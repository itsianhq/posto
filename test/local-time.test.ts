import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { LocalTime } from "@/components/local-time"
import { formatFullDate, formatListDate } from "@/lib/format"

const ms = Date.UTC(2026, 11, 30, 18, 42)

describe("LocalTime on the server", () => {
  for (const format of ["list", "full"] as const) {
    it(`never sends the server's own ${format} time as if it were the reader's`, () => {
      const html = renderToString(createElement(LocalTime, { ms, format }))
      expect(html).not.toContain(format === "full" ? formatFullDate(ms) : formatListDate(ms))
      expect(html).toContain("invisible")
      expect(html).toContain('dateTime="2026-12-30T18:42:00.000Z"')
    })
  }

  it("keeps the caller's classes", () => {
    expect(renderToString(createElement(LocalTime, { ms, className: "ml-auto" }))).toContain("ml-auto")
  })
})
