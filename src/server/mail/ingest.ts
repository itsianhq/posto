import PostalMime from "postal-mime"
import { and, eq, sql } from "drizzle-orm"
import { getDb, schema } from "@/server/db/client"
import { blobKeys, getBlob, putBlob } from "@/server/blobs"
import { flattenAddresses, splitAddress } from "@/server/mail/address"
import { readAuthResults } from "@/server/mail/auth-results"
import { htmlToText, makeSnippet, normalizeSubject, parseReferences } from "@/server/mail/text"
import { findThread, mergeParticipants } from "@/server/mail/threading"
import { indexMessage } from "@/server/mail/search"
import { pushToMailbox } from "@/server/push/notify"
import { notifyMailbox } from "@/server/realtime/notify"

export type InboundJob = {
  rawKey: string
  mailboxId: string
  envelopeFrom: string
  envelopeTo: string
  receivedAt: string
}

const INLINE_BODY_LIMIT = 64 * 1024

export async function ingestInbound(job: InboundJob): Promise<void> {
  const db = getDb()

  const already = await db.query.messages.findFirst({
    where: and(
      eq(schema.messages.mailboxId, job.mailboxId),
      eq(schema.messages.rawBlobKey, job.rawKey),
    ),
    columns: { id: true },
  })
  if (already) return

  const mailbox = await db.query.mailboxes.findFirst({
    where: eq(schema.mailboxes.id, job.mailboxId),
  })
  if (!mailbox) return

  const raw = await getBlob(job.rawKey)
  if (!raw) throw new Error(`raw message missing: ${job.rawKey}`)
  const email = await PostalMime.parse(await raw.arrayBuffer(), {
    attachmentEncoding: "arraybuffer",
  })

  const receivedAt = new Date(job.receivedAt)
  const auth = readAuthResults(email.headers)
  const from = flattenAddresses(email.from)[0] ?? { name: "", address: job.envelopeFrom.toLowerCase() }
  const to = flattenAddresses(email.to)
  const cc = flattenAddresses(email.cc)
  const replyTo = flattenAddresses(email.replyTo)
  const participants = [...new Set([from, ...to, ...cc].map((a) => a.address))]

  const ourDomains = new Set((await db.query.domains.findMany({ columns: { name: true } })).map((d) => d.name))
  const fromDomain = splitAddress(from.address)?.domain ?? ""
  const spoofed = ourDomains.has(fromDomain) && auth.dmarc !== "pass"
  const blocked = await isBlocked(job.mailboxId, from.address, fromDomain)
  const isSpam = auth.dmarc === "fail" || spoofed || blocked

  const messageId = crypto.randomUUID()
  const text = email.text ?? (email.html ? htmlToText(email.html) : "")
  const snippet = makeSnippet(text)
  const subject = (email.subject ?? "").trim()
  const references = parseReferences(email.references)
  const inReplyTo = parseReferences(email.inReplyTo)[0] ?? null

  let textBody: string | null = email.text ?? null
  let htmlBody: string | null = email.html ?? null
  let textBlobKey: string | null = null
  let htmlBlobKey: string | null = null
  if (textBody && textBody.length > INLINE_BODY_LIMIT) {
    textBlobKey = blobKeys.body(messageId, "text")
    await putBlob(textBlobKey, textBody, "text/plain; charset=utf-8")
    textBody = null
  }
  if (htmlBody && htmlBody.length > INLINE_BODY_LIMIT) {
    htmlBlobKey = blobKeys.body(messageId, "html")
    await putBlob(htmlBlobKey, htmlBody, "text/html; charset=utf-8")
    htmlBody = null
  }

  const attachmentRows: (typeof schema.attachments.$inferInsert)[] = []
  for (const att of email.attachments) {
    const id = crypto.randomUUID()
    const key = blobKeys.attachment(messageId, id)
    const content = typeof att.content === "string" ? new TextEncoder().encode(att.content) : att.content
    await putBlob(key, content, att.mimeType)
    attachmentRows.push({
      id,
      messageId,
      filename: att.filename ?? (att.contentId ? "inline" : "attachment"),
      mime: att.mimeType || "application/octet-stream",
      size: content.byteLength,
      blobKey: key,
      contentId: att.contentId ? att.contentId.replace(/^<|>$/g, "") : null,
      inline: att.disposition === "inline" || Boolean(att.related),
    })
  }
  const hasRealAttachments = attachmentRows.some((a) => !a.inline)

  const threadId = isSpam
    ? null
    : await findThread(db, {
        mailboxId: job.mailboxId,
        inReplyTo,
        references,
        subjectNorm: normalizeSubject(subject),
        participants,
        at: receivedAt,
      })

  const resolvedThreadId = threadId ?? crypto.randomUUID()
  const thread = threadId
    ? await db.query.threads.findFirst({ where: eq(schema.threads.id, threadId) })
    : null

  const writes = []
  if (!thread) {
    writes.push(
      db.insert(schema.threads).values({
        id: resolvedThreadId,
        mailboxId: job.mailboxId,
        subject,
        subjectNorm: normalizeSubject(subject),
        snippet,
        participantsJson: JSON.stringify(participants),
        folder: isSpam ? "spam" : "inbox",
        hasAttachments: hasRealAttachments,
        messageCount: 1,
        lastMessageAt: receivedAt,
        status: mailbox.type === "shared" ? "open" : null,
      }),
    )
  } else {
    const backToInbox = thread.folder === "archive" || thread.folder === "sent"
    writes.push(
      db
        .update(schema.threads)
        .set({
          snippet,
          participantsJson: mergeParticipants(thread.participantsJson, participants),
          hasAttachments: thread.hasAttachments || hasRealAttachments,
          messageCount: sql`${schema.threads.messageCount} + 1`,
          lastMessageAt: receivedAt > thread.lastMessageAt ? receivedAt : thread.lastMessageAt,
          folder: backToInbox ? "inbox" : thread.folder,
          status: thread.status === "closed" ? "open" : thread.status,
        })
        .where(eq(schema.threads.id, thread.id)),
    )
  }

  writes.push(
    db.insert(schema.messages).values({
      id: messageId,
      threadId: resolvedThreadId,
      mailboxId: job.mailboxId,
      direction: "in",
      rfcMessageId: email.messageId ?? null,
      inReplyTo,
      referencesJson: JSON.stringify(references),
      fromJson: JSON.stringify(from),
      toJson: JSON.stringify(to),
      ccJson: JSON.stringify(cc),
      replyToJson: JSON.stringify(replyTo),
      subject,
      snippet,
      textBody,
      htmlBody,
      textBlobKey,
      htmlBlobKey,
      rawBlobKey: job.rawKey,
      size: raw.size,
      sentAt: email.date ? new Date(email.date) : null,
      receivedAt,
      authSpf: auth.spf,
      authDkim: auth.dkim,
      authDmarc: auth.dmarc,
    }),
  )
  if (attachmentRows.length > 0) writes.push(db.insert(schema.attachments).values(attachmentRows))

  const [first, ...rest] = writes
  await db.batch([first!, ...rest])

  await indexMessage(db, {
    messageId,
    mailboxId: job.mailboxId,
    subject,
    sender: `${from.name} ${from.address}`,
    recipients: [...to, ...cc].map((a) => `${a.name} ${a.address}`).join(" "),
    body: text.slice(0, 200_000),
  })

  await notifyMailbox(job.mailboxId, {
    type: "message.new",
    mailboxId: job.mailboxId,
    threadId: resolvedThreadId,
    from: from.name || from.address,
    subject,
    snippet,
    spam: isSpam,
  })
  // Replies to a trashed conversation stay in the trash, so they don't ring anyone either.
  if (!isSpam && thread?.folder !== "trash" && thread?.folder !== "spam") {
    // The message is already saved: a push problem must not make the queue retry it.
    await pushToMailbox(job.mailboxId, {
      title: from.name || from.address,
      body: [subject || "(no subject)", snippet].filter(Boolean).join("\n"),
      url: `/mail/${job.mailboxId}/inbox/${resolvedThreadId}`,
      tag: resolvedThreadId,
    }).catch((err) => console.error("push failed", err))
  }
}

async function isBlocked(mailboxId: string, address: string, domain: string) {
  const rows = await getDb()
    .select({ pattern: schema.blockedSenders.pattern })
    .from(schema.blockedSenders)
    .where(eq(schema.blockedSenders.mailboxId, mailboxId))
  return rows.some((r) => r.pattern === address || r.pattern === `@${domain}`)
}
