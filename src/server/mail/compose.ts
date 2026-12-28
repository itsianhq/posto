import { eq } from "drizzle-orm"
import { getBlobText } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"
import type { EmailAddress } from "@/server/mail/address"
import { sanitizeEmailHtml } from "@/server/mail/render"

export const MAX_RECIPIENTS = 50
export const MAX_MESSAGE_BYTES = 25 * 1024 * 1024
export const UNDO_SECONDS = 10

const EMAIL = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]+$/

export function isEmail(value: string) {
  return EMAIL.test(value)
}

export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!)
}

export function addressLabel(a: EmailAddress) {
  return a.name ? `${a.name} <${a.address}>` : a.address
}

export async function mailboxAddress(mailboxId: string) {
  const db = getDb()
  const mailbox = await db.query.mailboxes.findFirst({ where: eq(schema.mailboxes.id, mailboxId) })
  if (!mailbox) throw new Error("Mailbox not found")
  const domain = await db.query.domains.findFirst({ where: eq(schema.domains.id, mailbox.domainId) })
  if (!domain) throw new Error("Domain not found")
  return { mailbox, domain, address: `${mailbox.localPart}@${domain.name}` }
}

export function prefixSubject(prefix: "Re" | "Fwd", subject: string) {
  const re = prefix === "Re" ? /^\s*re\s*:/i : /^\s*(fwd?|fw)\s*:/i
  return re.test(subject) ? subject : `${prefix}: ${subject}`.trim()
}

export function signatureHtml(signature: string | null | undefined) {
  if (!signature?.trim()) return ""
  return `<p></p><p>-- </p>${signature}`
}

export async function rawHtmlBody(source: typeof schema.messages.$inferSelect) {
  return source.htmlBody ?? (source.htmlBlobKey ? await getBlobText(source.htmlBlobKey) : null)
}

async function sourceBodyHtml(source: typeof schema.messages.$inferSelect, embeddedCids: Set<string>) {
  const html = await rawHtmlBody(source)
  if (html) {
    const { html: clean } = await sanitizeEmailHtml(html, (cid) => (embeddedCids.has(cid) ? `cid:${cid}` : null))
    return clean.replace(/<\/?(html|head|body)[^>]*>/gi, "")
  }
  const text = source.textBody ?? (source.textBlobKey ? await getBlobText(source.textBlobKey) : "") ?? ""
  return `<div style="white-space:pre-wrap">${escapeHtml(text)}</div>`
}

/**
 * The quoted original appended to a reply or forward when it is sent. Images it shows
 * inline survive only if their Content-ID is in `embeddedCids`, i.e. attached to the draft.
 */
export async function buildQuote(
  mode: "reply" | "reply_all" | "forward",
  source: typeof schema.messages.$inferSelect,
  embeddedCids = new Set<string>(),
) {
  const from = JSON.parse(source.fromJson) as EmailAddress
  const date = (source.sentAt ?? source.receivedAt ?? source.createdAt).toUTCString()
  const body = await sourceBodyHtml(source, embeddedCids)

  if (mode === "forward") {
    const to = (JSON.parse(source.toJson) as EmailAddress[]).map(addressLabel).join(", ")
    const cc = (JSON.parse(source.ccJson) as EmailAddress[]).map(addressLabel).join(", ")
    return `<br><div class="posto-forward">---------- Forwarded message ---------<br>From: ${escapeHtml(addressLabel(from))}<br>Date: ${escapeHtml(date)}<br>Subject: ${escapeHtml(source.subject)}<br>To: ${escapeHtml(to)}<br>${cc ? `Cc: ${escapeHtml(cc)}<br>` : ""}<br>${body}</div>`
  }
  return `<br><div class="posto-quote">On ${escapeHtml(date)}, ${escapeHtml(addressLabel(from))} wrote:<br><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${body}</blockquote></div>`
}

export function wrapHtml(inner: string) {
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${inner}</body></html>`
}
