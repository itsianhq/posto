import { describe, expect, it } from "vitest"
import { addSearchToken, parseSearch, searchToken, soleLabel } from "@/lib/search-query"

describe("parseSearch", () => {
  it("splits operators from free text", () => {
    const p = parseSearch('invoice from:bob@x.com to:ana has:attachment is:unread label:"Follow up" in:archive')
    expect(p.text).toEqual(["invoice"])
    expect(p.from).toEqual(["bob@x.com"])
    expect(p.to).toEqual(["ana"])
    expect(p.has).toEqual(["attachment"])
    expect(p.is).toEqual(["unread"])
    expect(p.labels).toEqual(["Follow up"])
    expect(p.in).toBe("archive")
  })

  it("parses dates as UTC day starts", () => {
    const p = parseSearch("after:2026-01-02 before:2026/2/1")
    expect(p.after).toBe(Date.UTC(2026, 0, 2))
    expect(p.before).toBe(Date.UTC(2026, 1, 1))
  })

  it("keeps unknown or invalid operators as text", () => {
    const p = parseSearch("https://example.com is:weird before:2026-02-31 note:")
    expect(p.text).toEqual(["https://example.com", "is:weird", "before:2026-02-31", "note:"])
    expect(p.is).toEqual([])
    expect(p.before).toBeNull()
  })

  it("normalizes aliases", () => {
    const p = parseSearch("in:all has:attachments assignee:Me assignee:nobody IS:Open")
    expect(p.in).toBe("anywhere")
    expect(p.has).toEqual(["attachment"])
    expect(p.assignee).toEqual(["me", "none"])
    expect(p.is).toEqual(["open"])
  })

  it("treats quoted phrases as text and tolerates a missing closing quote", () => {
    expect(parseSearch('"hello world" label:"Half').labels).toEqual(["Half"])
    expect(parseSearch('"hello world"').text).toEqual(["hello world"])
  })
})

describe("query helpers", () => {
  it("quotes values with spaces", () => {
    expect(searchToken("label", "Follow up")).toBe('label:"Follow up"')
    expect(searchToken("label", "vip")).toBe("label:vip")
  })

  it("adds tokens once", () => {
    expect(addSearchToken("invoice", "is:unread")).toBe("invoice is:unread")
    expect(addSearchToken("invoice IS:UNREAD", "is:unread")).toBe("invoice IS:UNREAD")
    expect(addSearchToken("  ", "is:unread")).toBe("is:unread")
  })

  it("detects a label-only query", () => {
    expect(soleLabel('label:"Follow up"')).toBe("Follow up")
    expect(soleLabel("label:vip is:unread")).toBeNull()
    expect(soleLabel(undefined)).toBeNull()
  })
})
