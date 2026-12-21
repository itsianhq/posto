const PREFIX = /^\s*((re|fwd?|aw|wg|sv|vs|antw|tr|r|rif|réf)\s*(\[\d+\])?\s*:\s*)+/i

export function normalizeSubject(subject: string | undefined | null) {
  return (subject ?? "").replace(PREFIX, "").replace(/\s+/g, " ").trim().toLowerCase()
}

export function htmlToText(html: string) {
  return html
    .replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
}

export function makeSnippet(text: string, length = 200) {
  const lines = text.split(/\r?\n/)
  const kept: string[] = []
  for (const line of lines) {
    if (/^\s*>/.test(line)) continue
    if (/^On .+wrote:\s*$/i.test(line.trim())) break
    kept.push(line)
  }
  const flat = kept.join(" ").replace(/\s+/g, " ").trim()
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat
}

export function parseReferences(value: string | undefined | null): string[] {
  if (!value) return []
  return value.match(/<[^<>\s]+>/g) ?? []
}
