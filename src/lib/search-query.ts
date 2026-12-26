import { VIEWS, type View } from "@/lib/mail-views"

/**
 * Search operators understood by the thread list. Parsing is shared by the server
 * (which turns the result into SQL and FTS) and the client (filter menu, label links).
 */
export const IS_VALUES = ["unread", "read", "starred", "unstarred", "open", "closed", "assigned", "unassigned"] as const
export type IsValue = (typeof IS_VALUES)[number]

export const HAS_VALUES = ["attachment", "note"] as const
export type HasValue = (typeof HAS_VALUES)[number]

export type SearchIn = View | "anywhere"

export type ParsedSearch = {
  /** Free text, matched against subject, sender, recipients and body. */
  text: string[]
  from: string[]
  to: string[]
  subject: string[]
  labels: string[]
  /** "me", "none", or a name/email fragment. */
  assignee: string[]
  is: IsValue[]
  has: HasValue[]
  in: SearchIn | null
  /** Epoch ms, exclusive upper bound (start of the given UTC day). */
  before: number | null
  /** Epoch ms, inclusive lower bound (start of the given UTC day). */
  after: number | null
}

const TOKEN = /([a-z]+):(?:"([^"]*)"?|(\S*))|"([^"]*)"?|(\S+)/gi

function parseDate(value: string): number | null {
  const m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(value)
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const t = Date.UTC(y, mo - 1, d)
  const check = new Date(t)
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null
  return t
}

export function emptySearch(): ParsedSearch {
  return {
    text: [],
    from: [],
    to: [],
    subject: [],
    labels: [],
    assignee: [],
    is: [],
    has: [],
    in: null,
    before: null,
    after: null,
  }
}

export function parseSearch(input: string): ParsedSearch {
  const out = emptySearch()
  for (const m of input.matchAll(TOKEN)) {
    const [whole, rawKey, quotedValue, bareValue, quoted, bare] = m as unknown as Array<string | undefined>
    if (quoted !== undefined) {
      if (quoted.trim()) out.text.push(quoted.trim())
      continue
    }
    if (bare !== undefined) {
      out.text.push(bare)
      continue
    }
    const key = rawKey!.toLowerCase()
    const value = (quotedValue ?? bareValue ?? "").trim()
    const lower = value.toLowerCase()
    if (!value) {
      out.text.push(whole!)
      continue
    }
    let ok = true
    switch (key) {
      case "from":
        out.from.push(value)
        break
      case "to":
        out.to.push(value)
        break
      case "subject":
        out.subject.push(value)
        break
      case "label":
        out.labels.push(value)
        break
      case "assignee":
        out.assignee.push(lower === "nobody" ? "none" : lower)
        break
      case "is":
        if ((IS_VALUES as readonly string[]).includes(lower)) out.is.push(lower as IsValue)
        else ok = false
        break
      case "has":
        if (lower === "attachment" || lower === "attachments") out.has.push("attachment")
        else if (lower === "note" || lower === "notes") out.has.push("note")
        else ok = false
        break
      case "in":
        if (lower === "anywhere" || lower === "all") out.in = "anywhere"
        else if ((VIEWS as readonly string[]).includes(lower)) out.in = lower as View
        else ok = false
        break
      case "before":
      case "after": {
        const t = parseDate(value)
        if (t === null) ok = false
        else if (key === "before") out.before = t
        else out.after = t
        break
      }
      default:
        ok = false
    }
    if (!ok) out.text.push(whole!)
  }
  return out
}

/** True when the query uses no operators and no text. */
export function isEmptySearch(p: ParsedSearch) {
  return (
    p.text.length + p.from.length + p.to.length + p.subject.length + p.labels.length + p.assignee.length + p.is.length + p.has.length === 0 &&
    p.in === null &&
    p.before === null &&
    p.after === null
  )
}

/** Formats one operator token, quoting the value when it contains spaces. */
export function searchToken(key: string, value: string) {
  return /[\s"]/.test(value) ? `${key}:"${value.replace(/"/g, "")}"` : `${key}:${value}`
}

/** Adds a token to a query unless an equivalent one is already there. */
export function addSearchToken(query: string, token: string) {
  const parts = query.trim() ? query.trim().split(/\s+/) : []
  if (parts.some((p) => p.toLowerCase() === token.toLowerCase())) return query.trim()
  return [...parts, token].join(" ")
}

/** If the query is exactly one `label:` filter, returns that label name. */
export function soleLabel(query: string | undefined): string | null {
  if (!query) return null
  const p = parseSearch(query)
  const { labels, ...rest } = p
  return labels.length === 1 && isEmptySearch({ ...rest, labels: [] }) ? labels[0] : null
}
