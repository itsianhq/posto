import { env } from "cloudflare:workers"
import { and, eq, sql } from "drizzle-orm"
import { getBlob } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"
import type { EmailAddress } from "@/server/mail/address"
import { mailboxAddress, wrapHtml } from "@/server/mail/compose"
import { indexMessage } from "@/server/mail/search"
import { notifyMailbox } from "@/server/realtime/notify"

export type OutboundJob = { messageId: string }

const RETRYABLE = new Set([
  "E_RATE_LIMIT_EXCEEDED",
  "E_RECIPIENT_NOT_ALLOWED",
  "E_SENDER_NOT_VERIFIED",
  "E_INTERNAL_SERVER_ERROR",
  "E_DELIVERY_FAILED",
])

const FRIENDLY: Record<string, string> = {
  E_RECIPIENT_PLAN_RESTRICTED:
    "Your Cloudflare account is on Workers Free, which only sends to verified addresses. Upgrade to Workers Paid.",
  E_RECIPIENT_SUPPRESSED: "A recipient is on the suppression list after an earlier bounce or complaint.",
  E_DAILY_LIMIT_EXCEEDED: "Cloudflare's daily sending limit for this account was reached. Try again tomorrow or request a higher limit.",
  E_TOO_MANY_RECIPIENTS: "Too many recipients for one message.",
  E_MESSAGE_TOO_LARGE: "The message is too large to send.",
  E_TOO_MANY_ATTACHMENTS: "Too many attachments (the limit is 32).",
}

export class RetryableSendError extends Error {}

function toAddr(a: EmailAddress) {
  return a.name ? { email: a.address, name: a.name } : a.address
}

export async function processOutbound(job: OutboundJob, attempt: number, maxAttempts: number) {
  const db = getDb()
  const claimed = await db
    .update(schema.messages)
    .set({ deliveryStatus: "sending" })
    .where(
      and(
        eq(schema.messages.id, job.messageId),
        eq(schema.messages.isDraft, false),
        sql`${schema.messages.deliveryStatus} IN ('queued', 'sending')`,
      ),
    )
  if (claimed.meta.changes === 0) return

  const msg = (await db.query.messages.findFirst({ where: eq(schema.messages.id, job.messageId) }))!
  const { mailbox, address } = await mailboxAddress(msg.mailboxId)
  const atts = await db.query.attachments.findMany({ where: eq(schema.attachments.messageId, msg.id) })

  const attachments: EmailAttachment[] = []
  for (const a of atts) {
    const obj = await getBlob(a.blobKey)
    if (!obj) continue
    const content = await obj.arrayBuffer()
    attachments.push(
      a.inline && a.contentId
        ? { disposition: "inline", contentId: a.contentId, content, filename: a.filename, type: a.mime }
        : { disposition: "attachment", content, filename: a.filename, type: a.mime },
    )
  }

  const references = JSON.parse(msg.referencesJson) as string[]
  const headers: Record<string, string> = {}
  if (msg.inReplyTo) headers["In-Reply-To"] = msg.inReplyTo
  if (references.length) headers["References"] = references.join(" ")

  const to = JSON.parse(msg.toJson) as EmailAddress[]
  const cc = JSON.parse(msg.ccJson) as EmailAddress[]
  const bcc = JSON.parse(msg.bccJson) as EmailAddress[]

  try {
    const result = await env.EMAIL.send({
      from: { email: address, name: mailbox.displayName },
      to: to.map(toAddr),
      ...(cc.length ? { cc: cc.map(toAddr) } : {}),
      ...(bcc.length ? { bcc: bcc.map(toAddr) } : {}),
      subject: msg.subject || "(no subject)",
      html: wrapHtml(msg.htmlBody ?? ""),
      text: msg.textBody ?? "",
      ...(attachments.length ? { attachments } : {}),
      ...(Object.keys(headers).length ? { headers } : {}),
    })

    await db
      .update(schema.messages)
      .set({ deliveryStatus: "sent", rfcMessageId: result.messageId, deliveryDetail: null })
      .where(eq(schema.messages.id, msg.id))

    await indexMessage(db, {
      messageId: msg.id,
      mailboxId: msg.mailboxId,
      subject: msg.subject,
      sender: `${mailbox.displayName} ${address}`,
      recipients: [...to, ...cc, ...bcc].map((a) => `${a.name} ${a.address}`).join(" "),
      body: (msg.textBody ?? "").slice(0, 200_000),
    })
    await rememberContacts(msg.mailboxId, [...to, ...cc, ...bcc])
    await notifyMailbox(msg.mailboxId, {
      type: "message.status",
      mailboxId: msg.mailboxId,
      threadId: msg.threadId,
      messageId: msg.id,
      status: "sent",
    })
  } catch (err) {
    const code = (err as { code?: string }).code ?? ""
    const message = err instanceof Error ? err.message : String(err)
    const retryable = RETRYABLE.has(code) || (!code && !(err instanceof TypeError))
    if (retryable && attempt < maxAttempts) {
      await db.update(schema.messages).set({ deliveryStatus: "queued" }).where(eq(schema.messages.id, msg.id))
      throw new RetryableSendError(`${code || "error"}: ${message}`)
    }
    await db
      .update(schema.messages)
      .set({ deliveryStatus: "failed", deliveryDetail: FRIENDLY[code] ?? `${message}${code ? ` (${code})` : ""}` })
      .where(eq(schema.messages.id, msg.id))
    await notifyMailbox(msg.mailboxId, {
      type: "message.status",
      mailboxId: msg.mailboxId,
      threadId: msg.threadId,
      messageId: msg.id,
      status: "failed",
    })
  }
}

async function rememberContacts(mailboxId: string, people: EmailAddress[]) {
  const db = getDb()
  const now = new Date()
  for (const p of people) {
    await db
      .insert(schema.contacts)
      .values({ mailboxId, email: p.address.toLowerCase(), name: p.name || null, useCount: 1, lastUsedAt: now })
      .onConflictDoUpdate({
        target: [schema.contacts.mailboxId, schema.contacts.email],
        set: {
          useCount: sql`${schema.contacts.useCount} + 1`,
          lastUsedAt: now,
          name: sql`coalesce(${p.name || null}, ${schema.contacts.name})`,
        },
      })
  }
}
