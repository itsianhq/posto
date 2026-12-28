import { createServerFn } from "@tanstack/react-start"
import { env } from "cloudflare:workers"
import { and, desc, eq, inArray, like, or, sql } from "drizzle-orm"
import { z } from "zod"
import { blobKeys, deleteBlobs, getBlob, putBlob } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"
import { discardDraft } from "@/server/mail/drafts"
import { requireMailbox, requireUser } from "@/server/mail/access"
import type { EmailAddress } from "@/server/mail/address"
import {
  MAX_MESSAGE_BYTES,
  MAX_RECIPIENTS,
  UNDO_SECONDS,
  buildQuote,
  isEmail,
  mailboxAddress,
  prefixSubject,
  rawHtmlBody,
  signatureHtml,
} from "@/server/mail/compose"
import { referencedCids } from "@/server/mail/render"
import { htmlToText, makeSnippet, normalizeSubject } from "@/server/mail/text"
import { mergeParticipants } from "@/server/mail/threading"
import { notifyMailbox } from "@/server/realtime/notify"

const MODES = ["new", "reply", "reply_all", "forward"] as const

export type DraftView = {
  id: string
  /** False until the draft is stored, which happens on the first edit. */
  saved: boolean
  sourceMessageId: string | null
  mailboxId: string
  mode: (typeof MODES)[number]
  to: EmailAddress[]
  cc: EmailAddress[]
  bcc: EmailAddress[]
  subject: string
  html: string
  attachments: Array<{ id: string; filename: string; size: number; mime: string }>
  updatedAt: number
}

async function loadDraft(userId: string, draftId: string) {
  const db = getDb()
  const draft = await db.query.messages.findFirst({
    where: and(eq(schema.messages.id, draftId), eq(schema.messages.isDraft, true)),
  })
  if (!draft || draft.createdBy !== userId) throw new Error("Draft not found.")
  await requireMailbox(userId, draft.mailboxId)
  return draft
}

async function toView(draft: typeof schema.messages.$inferSelect): Promise<DraftView> {
  const atts = await getDb().query.attachments.findMany({
    where: eq(schema.attachments.messageId, draft.id),
  })
  return {
    id: draft.id,
    saved: true,
    sourceMessageId: draft.sourceMessageId,
    mailboxId: draft.mailboxId,
    mode: draft.composeMode ?? "new",
    to: JSON.parse(draft.toJson),
    cc: JSON.parse(draft.ccJson),
    bcc: JSON.parse(draft.bccJson),
    subject: draft.subject,
    html: draft.htmlBody ?? "",
    attachments: atts.filter((a) => !a.inline).map((a) => ({ id: a.id, filename: a.filename, size: a.size, mime: a.mime })),
    updatedAt: draft.updatedAt.getTime(),
  }
}

function dedupe(list: EmailAddress[], exclude: Set<string>) {
  const seen = new Set<string>()
  return list.filter((a) => {
    const key = a.address.toLowerCase()
    if (exclude.has(key) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

const draftSource = z.object({
  mailboxId: z.string(),
  mode: z.enum(MODES),
  sourceMessageId: z.string().optional(),
})

/** Everything a new draft starts with: who it's to, its subject, signature and forwarded files. */
async function startDraft(userId: string, data: z.infer<typeof draftSource>) {
  await requireMailbox(userId, data.mailboxId)
  const db = getDb()
  const { mailbox, address } = await mailboxAddress(data.mailboxId)
  const start = {
    mailbox,
    from: { name: mailbox.displayName, address } satisfies EmailAddress,
    threadId: null as string | null,
    to: [] as EmailAddress[],
    cc: [] as EmailAddress[],
    subject: "",
    html: signatureHtml(mailbox.signatureHtml),
    inReplyTo: null as string | null,
    references: [] as string[],
    files: [] as Array<{ source: typeof schema.attachments.$inferSelect; embedded: boolean }>,
  }
  if (data.mode === "new" || !data.sourceMessageId) return start

  const source = await db.query.messages.findFirst({
    where: and(eq(schema.messages.id, data.sourceMessageId), eq(schema.messages.mailboxId, data.mailboxId)),
  })
  if (!source) throw new Error("Original message not found.")
  start.threadId = source.threadId

  if (data.mode === "forward") {
    start.subject = prefixSubject("Fwd", source.subject)
    const atts = await db.query.attachments.findMany({ where: eq(schema.attachments.messageId, source.id) })
    // Images shown inside the original stay embedded; everything else is a normal attachment.
    const shown = referencedCids(await rawHtmlBody(source))
    start.files = atts.map((a) => ({ source: a, embedded: a.contentId !== null && shown.has(a.contentId) }))
    return start
  }

  const from = JSON.parse(source.fromJson) as EmailAddress
  const srcTo = JSON.parse(source.toJson) as EmailAddress[]
  const srcCc = JSON.parse(source.ccJson) as EmailAddress[]
  const srcReplyTo = JSON.parse(source.replyToJson) as EmailAddress[]
  const self = new Set([address.toLowerCase()])
  start.subject = prefixSubject("Re", source.subject)
  const primary = source.direction === "out" ? srcTo : srcReplyTo.length ? srcReplyTo : [from]
  start.to = dedupe(primary, self)
  if (data.mode === "reply_all") {
    const extra = source.direction === "out" ? srcCc : [...srcTo, ...srcCc]
    start.cc = dedupe(extra, new Set([...self, ...start.to.map((a) => a.address.toLowerCase())]))
  }
  start.inReplyTo = source.rfcMessageId
  start.references = [
    ...(JSON.parse(source.referencesJson) as string[]),
    ...(source.rfcMessageId ? [source.rfcMessageId] : []),
  ].slice(-30)
  return start
}

/**
 * What the composer shows when it opens. Nothing is stored until the person writes
 * something, which is when the composer calls createDraft with this id.
 */
export const prepareDraft = createServerFn({ method: "GET" })
  .validator(draftSource)
  .handler(async ({ data }): Promise<DraftView> => {
    const user = await requireUser()
    const start = await startDraft(user.id, data)
    return {
      id: crypto.randomUUID(),
      saved: false,
      sourceMessageId: data.sourceMessageId ?? null,
      mailboxId: data.mailboxId,
      mode: data.mode,
      to: start.to,
      cc: start.cc,
      bcc: [],
      subject: start.subject,
      html: start.html,
      attachments: start.files
        .filter((f) => !f.embedded)
        .map(({ source: a }) => ({ id: a.id, filename: a.filename, size: a.size, mime: a.mime })),
      updatedAt: Date.now(),
    }
  })

/** Stores a prepared draft. Safe to repeat with the same id if a response got lost. */
export const createDraft = createServerFn({ method: "POST" })
  .validator(draftSource.extend({ draftId: z.uuid() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const db = getDb()
    const draftId = data.draftId
    const existing = await db.query.messages.findFirst({ where: eq(schema.messages.id, draftId) })
    if (existing) return toView(await loadDraft(user.id, draftId))

    const start = await startDraft(user.id, data)
    const copies: (typeof schema.attachments.$inferInsert)[] = []
    for (const { source: a, embedded } of start.files) {
      const obj = await getBlob(a.blobKey)
      if (!obj) continue
      const id = crypto.randomUUID()
      const key = blobKeys.attachment(draftId, id)
      await putBlob(key, await obj.arrayBuffer(), a.mime)
      copies.push({
        id,
        messageId: draftId,
        filename: a.filename,
        mime: a.mime,
        size: a.size,
        blobKey: key,
        inline: embedded,
        contentId: embedded ? a.contentId : null,
      })
    }

    const threadId = start.threadId ?? crypto.randomUUID()
    if (!start.threadId) {
      await db.insert(schema.threads).values({
        id: threadId,
        mailboxId: data.mailboxId,
        folder: "drafts",
        messageCount: 0,
        status: start.mailbox.type === "shared" ? "open" : null,
      })
    }
    await db.insert(schema.messages).values({
      id: draftId,
      threadId,
      mailboxId: data.mailboxId,
      direction: "out",
      isDraft: true,
      composeMode: data.mode,
      sourceMessageId: data.mode === "new" ? null : (data.sourceMessageId ?? null),
      inReplyTo: start.inReplyTo,
      referencesJson: JSON.stringify(start.references),
      fromJson: JSON.stringify(start.from),
      toJson: JSON.stringify(start.to),
      ccJson: JSON.stringify(start.cc),
      subject: start.subject,
      htmlBody: start.html,
      createdBy: user.id,
    })
    if (copies.length) await db.insert(schema.attachments).values(copies)

    return toView((await db.query.messages.findFirst({ where: eq(schema.messages.id, draftId) }))!)
  })

export const getDraft = createServerFn({ method: "GET" })
  .validator(z.object({ draftId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    return toView(await loadDraft(user.id, data.draftId))
  })

const addressSchema = z.object({ name: z.string().max(200).default(""), address: z.string().max(320) })

export const saveDraft = createServerFn({ method: "POST" })
  .validator(
    z.object({
      draftId: z.string(),
      mailboxId: z.string().optional(),
      to: z.array(addressSchema).max(200),
      cc: z.array(addressSchema).max(200),
      bcc: z.array(addressSchema).max(200),
      subject: z.string().max(998),
      html: z.string().max(2_000_000),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    const draft = await loadDraft(user.id, data.draftId)
    const db = getDb()

    let mailboxId = draft.mailboxId
    let fromJson = draft.fromJson
    if (data.mailboxId && data.mailboxId !== draft.mailboxId && draft.composeMode === "new") {
      await requireMailbox(user.id, data.mailboxId)
      const { mailbox, address } = await mailboxAddress(data.mailboxId)
      mailboxId = data.mailboxId
      fromJson = JSON.stringify({ name: mailbox.displayName, address })
      await db.update(schema.threads).set({ mailboxId }).where(eq(schema.threads.id, draft.threadId))
    }

    const text = htmlToText(data.html)
    await db
      .update(schema.messages)
      .set({
        mailboxId,
        fromJson,
        toJson: JSON.stringify(data.to),
        ccJson: JSON.stringify(data.cc),
        bccJson: JSON.stringify(data.bcc),
        subject: data.subject,
        htmlBody: data.html,
        textBody: text,
        snippet: makeSnippet(text),
      })
      .where(eq(schema.messages.id, draft.id))

    if (draft.composeMode === "new") {
      await db
        .update(schema.threads)
        .set({ subject: data.subject, subjectNorm: normalizeSubject(data.subject), snippet: makeSnippet(text) })
        .where(and(eq(schema.threads.id, draft.threadId), eq(schema.threads.messageCount, 0)))
    }
    return { savedAt: Date.now() }
  })

export const deleteDraft = createServerFn({ method: "POST" })
  .validator(z.object({ draftId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    await discardDraft(await loadDraft(user.id, data.draftId))
    return { ok: true }
  })

export const removeDraftAttachment = createServerFn({ method: "POST" })
  .validator(z.object({ draftId: z.string(), attachmentId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const draft = await loadDraft(user.id, data.draftId)
    const db = getDb()
    const att = await db.query.attachments.findFirst({
      where: and(eq(schema.attachments.id, data.attachmentId), eq(schema.attachments.messageId, draft.id)),
    })
    if (att) {
      await db.delete(schema.attachments).where(eq(schema.attachments.id, att.id))
      await deleteBlobs([att.blobKey])
    }
    return { ok: true }
  })

export const sendDraft = createServerFn({ method: "POST" })
  .validator(z.object({ draftId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const draft = await loadDraft(user.id, data.draftId)
    const member = await requireMailbox(user.id, draft.mailboxId)
    if (!member.canSend) throw new Error("You can read this mailbox but not send from it.")
    const db = getDb()

    const to = JSON.parse(draft.toJson) as EmailAddress[]
    const cc = JSON.parse(draft.ccJson) as EmailAddress[]
    const bcc = JSON.parse(draft.bccJson) as EmailAddress[]
    const all = [...to, ...cc, ...bcc]
    if (all.length === 0) throw new Error("Add at least one recipient.")
    if (all.length > MAX_RECIPIENTS) throw new Error(`You can send to at most ${MAX_RECIPIENTS} recipients at once.`)
    const bad = all.find((a) => !isEmail(a.address))
    if (bad) throw new Error(`"${bad.address}" isn't a valid email address.`)

    const atts = await db.query.attachments.findMany({ where: eq(schema.attachments.messageId, draft.id) })
    let html = draft.htmlBody ?? ""
    if (draft.sourceMessageId && draft.composeMode && draft.composeMode !== "new") {
      const source = await db.query.messages.findFirst({ where: eq(schema.messages.id, draft.sourceMessageId) })
      const embedded = new Set(atts.flatMap((a) => (a.inline && a.contentId ? [a.contentId] : [])))
      if (source) html += await buildQuote(draft.composeMode, source, embedded)
    }
    const text = htmlToText(html).replace(/\n{3,}/g, "\n\n").trim()
    const size = new TextEncoder().encode(html).length * 2 + atts.reduce((n, a) => n + Math.ceil(a.size * 1.37), 0)
    if (size > MAX_MESSAGE_BYTES) throw new Error("This message is over the 25 MB limit. Remove some attachments.")

    const now = new Date()
    const thread = (await db.query.threads.findFirst({ where: eq(schema.threads.id, draft.threadId) }))!
    const participants = all.map((a) => a.address.toLowerCase())
    const ownBody = makeSnippet(htmlToText(draft.htmlBody ?? ""))
    const subject = draft.subject.trim() || (thread.subject ?? "")

    await db.batch([
      db
        .update(schema.messages)
        .set({
          isDraft: false,
          deliveryStatus: "queued",
          subject,
          htmlBody: html,
          textBody: text,
          snippet: ownBody,
          sentAt: now,
          size,
        })
        .where(and(eq(schema.messages.id, draft.id), eq(schema.messages.isDraft, true))),
      db
        .update(schema.threads)
        .set({
          subject: thread.messageCount === 0 ? subject : thread.subject,
          subjectNorm: thread.messageCount === 0 ? normalizeSubject(subject) : thread.subjectNorm,
          snippet: ownBody,
          messageCount: sql`${schema.threads.messageCount} + 1`,
          lastMessageAt: now,
          participantsJson: mergeParticipants(thread.participantsJson, participants),
          hasAttachments: thread.hasAttachments || atts.some((a) => !a.inline),
          folder: thread.messageCount === 0 || thread.folder === "drafts" ? "sent" : thread.folder,
        })
        .where(eq(schema.threads.id, thread.id)),
      db
        .insert(schema.threadReads)
        .values({ threadId: thread.id, userId: user.id, readAt: new Date(now.getTime() + 1000) })
        .onConflictDoUpdate({
          target: [schema.threadReads.threadId, schema.threadReads.userId],
          set: { readAt: new Date(now.getTime() + 1000) },
        }),
    ])

    await env.OUTBOUND_QUEUE.send({ messageId: draft.id }, { delaySeconds: UNDO_SECONDS })
    await notifyMailbox(draft.mailboxId, { type: "thread.updated", mailboxId: draft.mailboxId, threadIds: [thread.id] })
    return { messageId: draft.id, threadId: thread.id, undoSeconds: UNDO_SECONDS }
  })

export const undoSend = createServerFn({ method: "POST" })
  .validator(z.object({ messageId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const db = getDb()
    const msg = await db.query.messages.findFirst({ where: eq(schema.messages.id, data.messageId) })
    if (!msg || msg.createdBy !== user.id) throw new Error("Message not found.")

    const res = await db
      .update(schema.messages)
      .set({ isDraft: true, deliveryStatus: null, sentAt: null })
      .where(and(eq(schema.messages.id, msg.id), eq(schema.messages.deliveryStatus, "queued")))
    if (res.meta.changes === 0) return { undone: false as const }

    if (msg.sourceMessageId && msg.composeMode !== "new") {
      // Strip the quote that sending appended; the composer adds it again on the next send.
      const cut = (msg.htmlBody ?? "").search(/<br><div class="posto-(quote|forward)">/)
      if (cut >= 0) {
        await db
          .update(schema.messages)
          .set({ htmlBody: msg.htmlBody!.slice(0, cut) })
          .where(eq(schema.messages.id, msg.id))
      }
    }
    const thread = await db.query.threads.findFirst({ where: eq(schema.threads.id, msg.threadId) })
    if (thread) {
      const remaining = Math.max(0, thread.messageCount - 1)
      await db
        .update(schema.threads)
        .set({ messageCount: remaining, folder: remaining === 0 ? "drafts" : thread.folder })
        .where(eq(schema.threads.id, thread.id))
    }
    await notifyMailbox(msg.mailboxId, { type: "thread.updated", mailboxId: msg.mailboxId, threadIds: [msg.threadId] })
    return { undone: true as const, draftId: msg.id, threadId: msg.threadId, mailboxId: msg.mailboxId }
  })

export const searchContacts = createServerFn({ method: "GET" })
  .validator(z.object({ q: z.string().max(100) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const db = getDb()
    const q = data.q.trim().toLowerCase()
    if (!q) return [] as EmailAddress[]
    const memberships = await db
      .select({ mailboxId: schema.mailboxMembers.mailboxId })
      .from(schema.mailboxMembers)
      .where(eq(schema.mailboxMembers.userId, user.id))
    const ids = memberships.map((m) => m.mailboxId)
    const pattern = `%${q.replace(/[%_]/g, "")}%`

    const [contacts, internal] = await Promise.all([
      ids.length
        ? db
            .select({ name: schema.contacts.name, address: schema.contacts.email })
            .from(schema.contacts)
            .where(
              and(
                inArray(schema.contacts.mailboxId, ids),
                or(like(schema.contacts.email, pattern), like(schema.contacts.name, pattern)),
              ),
            )
            .orderBy(desc(schema.contacts.useCount))
            .limit(10)
        : [],
      db.all<{ name: string; address: string }>(sql`
        SELECT m.display_name AS name, m.local_part || '@' || d.name AS address
          FROM mailboxes m JOIN domains d ON d.id = m.domain_id
         WHERE lower(m.local_part || '@' || d.name) LIKE ${pattern} OR lower(m.display_name) LIKE ${pattern}
         LIMIT 5`),
    ])
    const seen = new Set<string>()
    return [...internal, ...contacts]
      .map((c) => ({ name: c.name ?? "", address: c.address.toLowerCase() }))
      .filter((c) => (seen.has(c.address) ? false : (seen.add(c.address), true)))
      .slice(0, 8)
  })

export const listSendableMailboxes = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser()
  const rows = await getDb().all<{ id: string; address: string; displayName: string; type: string }>(sql`
    SELECT m.id, m.local_part || '@' || d.name AS address, m.display_name AS displayName, m.type
      FROM mailbox_members mm JOIN mailboxes m ON m.id = mm.mailbox_id JOIN domains d ON d.id = m.domain_id
     WHERE mm.user_id = ${user.id} AND mm.can_send = 1
     ORDER BY m.type = 'shared', address`)
  return rows
})
