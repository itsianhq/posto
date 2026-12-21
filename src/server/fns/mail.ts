import { createServerFn } from "@tanstack/react-start"
import { and, asc, eq, inArray, sql } from "drizzle-orm"
import { z } from "zod"
import { getBlobText } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"
import { requireMailbox, requireThread, requireUser } from "@/server/mail/access"
import type { EmailAddress } from "@/server/mail/address"
import { sanitizeEmailHtml } from "@/server/mail/render"
import { toFtsQuery } from "@/server/mail/search"
import { deleteThreadsForever } from "@/server/mail/delete"
import { notifyMailbox } from "@/server/realtime/notify"
import { FOLDERS, VIEWS, type View } from "@/lib/mail-views"

export type { View }

export const getSidebar = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser()
  const db = getDb()
  const rows = await db.all<{
    id: string
    localPart: string
    domain: string
    displayName: string
    type: "personal" | "shared"
    role: "owner" | "member"
    canSend: number
    unread: number
    drafts: number
  }>(sql`
    SELECT m.id, m.local_part AS localPart, d.name AS domain, m.display_name AS displayName,
           m.type, mm.role, mm.can_send AS canSend,
           (SELECT count(*) FROM threads t
              LEFT JOIN thread_reads r ON r.thread_id = t.id AND r.user_id = ${user.id}
             WHERE t.mailbox_id = m.id AND t.folder = 'inbox'
               AND (r.read_at IS NULL OR r.read_at < t.last_message_at)) AS unread,
           (SELECT count(*) FROM messages x WHERE x.mailbox_id = m.id AND x.is_draft = 1
               AND x.created_by = ${user.id}) AS drafts
      FROM mailbox_members mm
      JOIN mailboxes m ON m.id = mm.mailbox_id
      JOIN domains d ON d.id = m.domain_id
     WHERE mm.user_id = ${user.id}
     ORDER BY m.type = 'shared', d.name, m.local_part
  `)
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role ?? "member" },
    mailboxes: rows.map((r) => ({
      id: r.id,
      address: `${r.localPart}@${r.domain}`,
      displayName: r.displayName,
      type: r.type,
      role: r.role,
      canSend: Boolean(r.canSend),
      unread: r.unread,
      drafts: r.drafts,
    })),
  }
})

const listInput = z.object({
  mailboxId: z.string(),
  view: z.enum(VIEWS),
  q: z.string().max(200).optional(),
  before: z.number().optional(),
})

export type ThreadSummary = {
  id: string
  subject: string
  snippet: string
  senders: string[]
  messageCount: number
  lastMessageAt: number
  unread: boolean
  starred: boolean
  hasAttachments: boolean
  folder: string
  status: "open" | "closed" | null
  assigneeName: string | null
  hasDraft: boolean
}

const PAGE = 50

export const listThreads = createServerFn({ method: "GET" })
  .validator(listInput)
  .handler(async ({ data }) => {
    const user = await requireUser()
    await requireMailbox(user.id, data.mailboxId)
    const db = getDb()

    const where = [sql`t.mailbox_id = ${data.mailboxId}`]
    if (data.view === "starred") where.push(sql`t.starred = 1 AND t.folder NOT IN ('trash', 'spam')`)
    else if (data.view === "assigned")
      where.push(sql`t.assignee_user_id = ${user.id} AND t.folder NOT IN ('trash', 'spam')`)
    else if (data.view === "drafts")
      where.push(sql`EXISTS (SELECT 1 FROM messages d WHERE d.thread_id = t.id AND d.is_draft = 1 AND d.created_by = ${user.id})`)
    else if (data.view === "sent")
      where.push(sql`EXISTS (SELECT 1 FROM messages s WHERE s.thread_id = t.id AND s.direction = 'out' AND s.is_draft = 0) AND t.folder NOT IN ('trash', 'spam')`)
    else where.push(sql`t.folder = ${data.view} AND t.message_count > 0`)

    const fts = data.q ? toFtsQuery(data.q) : null
    if (data.q && !fts) return { threads: [] as ThreadSummary[], nextBefore: null }
    if (fts) {
      where.push(sql`t.id IN (SELECT m.thread_id FROM messages_fts f JOIN messages m ON m.id = f.message_id
                               WHERE f.mailbox_id = ${data.mailboxId} AND messages_fts MATCH ${fts})`)
    }
    if (data.before) where.push(sql`t.last_message_at < ${data.before}`)

    const rows = await db.all<{
      id: string
      subject: string
      snippet: string
      messageCount: number
      lastMessageAt: number
      starred: number
      hasAttachments: number
      folder: string
      status: "open" | "closed" | null
      assigneeName: string | null
      readAt: number | null
      senders: string | null
      hasDraft: number
    }>(sql`
      SELECT t.id, t.subject, t.snippet, t.message_count AS messageCount, t.last_message_at AS lastMessageAt,
             t.starred, t.has_attachments AS hasAttachments, t.folder, t.status,
             u.name AS assigneeName, r.read_at AS readAt,
             (SELECT json_group_array(s) FROM (
                SELECT COALESCE(NULLIF(json_extract(m.from_json, '$.name'), ''), json_extract(m.from_json, '$.address')) AS s
                  FROM messages m WHERE m.thread_id = t.id AND m.is_draft = 0
                 GROUP BY s ORDER BY max(m.created_at) LIMIT 3)) AS senders,
             EXISTS (SELECT 1 FROM messages d WHERE d.thread_id = t.id AND d.is_draft = 1 AND d.created_by = ${user.id}) AS hasDraft
        FROM threads t
        LEFT JOIN thread_reads r ON r.thread_id = t.id AND r.user_id = ${user.id}
        LEFT JOIN user u ON u.id = t.assignee_user_id
       WHERE ${sql.join(where, sql` AND `)}
       ORDER BY t.last_message_at DESC
       LIMIT ${PAGE + 1}
    `)

    const threads: ThreadSummary[] = rows.slice(0, PAGE).map((r) => ({
      id: r.id,
      subject: r.subject,
      snippet: r.snippet,
      senders: (JSON.parse(r.senders ?? "[]") as Array<string | null>).filter(Boolean) as string[],
      messageCount: r.messageCount,
      lastMessageAt: r.lastMessageAt,
      unread: r.readAt === null || r.readAt < r.lastMessageAt,
      starred: Boolean(r.starred),
      hasAttachments: Boolean(r.hasAttachments),
      folder: r.folder,
      status: r.status,
      assigneeName: r.assigneeName,
      hasDraft: Boolean(r.hasDraft),
    }))
    return {
      threads,
      nextBefore: rows.length > PAGE ? threads[threads.length - 1]!.lastMessageAt : null,
    }
  })

export type MessageView = {
  id: string
  direction: "in" | "out"
  isDraft: boolean
  from: EmailAddress
  to: EmailAddress[]
  cc: EmailAddress[]
  replyTo: EmailAddress[]
  subject: string
  snippet: string
  date: number
  text: string | null
  html: string | null
  hasRemoteImages: boolean
  attachments: Array<{ id: string; filename: string; mime: string; size: number; inline: boolean }>
  auth: { spf: string | null; dkim: string | null; dmarc: string | null }
  deliveryStatus: string | null
  deliveryDetail: string | null
  rfcMessageId: string | null
}

export const getThread = createServerFn({ method: "GET" })
  .validator(z.object({ threadId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { thread } = await requireThread(user.id, data.threadId)
    const db = getDb()

    const all = await db.query.messages.findMany({
      where: eq(schema.messages.threadId, thread.id),
      orderBy: asc(schema.messages.createdAt),
    })
    const messages = all.filter((m) => !m.isDraft)
    const myDraftIds = all.filter((m) => m.isDraft && m.createdBy === user.id).map((m) => m.id)
    const atts = messages.length
      ? await db.query.attachments.findMany({
          where: inArray(
            schema.attachments.messageId,
            messages.map((m) => m.id),
          ),
        })
      : []

    const views: MessageView[] = []
    for (const m of messages) {
      const mine = atts.filter((a) => a.messageId === m.id)
      const text = m.textBody ?? (m.textBlobKey ? await getBlobText(m.textBlobKey) : null)
      const rawHtml = m.htmlBody ?? (m.htmlBlobKey ? await getBlobText(m.htmlBlobKey) : null)
      const rendered = rawHtml
        ? await sanitizeEmailHtml(rawHtml, (cid) => {
            const att = mine.find((a) => a.contentId === cid)
            return att ? `/api/attachments/${att.id}` : null
          })
        : null
      const referencedCids = new Set(
        [...(rawHtml?.matchAll(/cid:([^"'\s)>]+)/gi) ?? [])].map((x) => x[1]!.replace(/^<|>$/g, "")),
      )
      views.push({
        id: m.id,
        direction: m.direction,
        isDraft: m.isDraft,
        from: JSON.parse(m.fromJson) as EmailAddress,
        to: JSON.parse(m.toJson) as EmailAddress[],
        cc: JSON.parse(m.ccJson) as EmailAddress[],
        replyTo: JSON.parse(m.replyToJson) as EmailAddress[],
        subject: m.subject,
        snippet: m.snippet,
        date: (m.sentAt ?? m.receivedAt ?? m.createdAt).getTime(),
        text,
        html: rendered?.html ?? null,
        hasRemoteImages: rendered?.hasRemoteImages ?? false,
        attachments: mine
          .filter((a) => !(a.contentId && referencedCids.has(a.contentId)))
          .map((a) => ({ id: a.id, filename: a.filename, mime: a.mime, size: a.size, inline: a.inline })),
        auth: { spf: m.authSpf, dkim: m.authDkim, dmarc: m.authDmarc },
        deliveryStatus: m.deliveryStatus,
        deliveryDetail: m.deliveryDetail,
        rfcMessageId: m.rfcMessageId,
      })
    }

    await db
      .insert(schema.threadReads)
      .values({ threadId: thread.id, userId: user.id, readAt: new Date() })
      .onConflictDoUpdate({
        target: [schema.threadReads.threadId, schema.threadReads.userId],
        set: { readAt: new Date() },
      })

    const assignee = thread.assigneeUserId
      ? await db.query.user.findFirst({ where: eq(schema.user.id, thread.assigneeUserId) })
      : null

    return {
      thread: {
        id: thread.id,
        mailboxId: thread.mailboxId,
        subject: thread.subject,
        folder: thread.folder,
        starred: thread.starred,
        status: thread.status,
        assignee: assignee ? { id: assignee.id, name: assignee.name } : null,
      },
      messages: views,
      draftIds: myDraftIds,
    }
  })

const ACTIONS = [
  "archive",
  "inbox",
  "trash",
  "spam",
  "not_spam",
  "read",
  "unread",
  "star",
  "unstar",
  "delete_forever",
  "close",
  "reopen",
] as const
export type ThreadAction = (typeof ACTIONS)[number]

export const threadAction = createServerFn({ method: "POST" })
  .validator(
    z.object({
      mailboxId: z.string(),
      threadIds: z.array(z.string()).min(1).max(200),
      action: z.enum(ACTIONS),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    await requireMailbox(user.id, data.mailboxId)
    const db = getDb()
    const scope = and(
      eq(schema.threads.mailboxId, data.mailboxId),
      inArray(schema.threads.id, data.threadIds),
    )
    const setFolder = (folder: (typeof FOLDERS)[number]) =>
      db.update(schema.threads).set({ folder }).where(scope)

    switch (data.action) {
      case "archive":
        await setFolder("archive")
        break
      case "inbox":
      case "not_spam":
        await setFolder("inbox")
        break
      case "trash":
        await setFolder("trash")
        break
      case "spam":
        await setFolder("spam")
        break
      case "star":
      case "unstar":
        await db.update(schema.threads).set({ starred: data.action === "star" }).where(scope)
        break
      case "close":
      case "reopen":
        await db
          .update(schema.threads)
          .set({ status: data.action === "close" ? "closed" : "open" })
          .where(scope)
        break
      case "read": {
        const now = new Date()
        for (const threadId of data.threadIds) {
          await db
            .insert(schema.threadReads)
            .values({ threadId, userId: user.id, readAt: now })
            .onConflictDoUpdate({
              target: [schema.threadReads.threadId, schema.threadReads.userId],
              set: { readAt: now },
            })
        }
        break
      }
      case "unread":
        await db
          .delete(schema.threadReads)
          .where(
            and(
              eq(schema.threadReads.userId, user.id),
              inArray(schema.threadReads.threadId, data.threadIds),
            ),
          )
        break
      case "delete_forever":
        await deleteThreadsForever(data.mailboxId, data.threadIds)
        break
    }

    if (data.action !== "read" && data.action !== "unread") {
      await notifyMailbox(data.mailboxId, {
        type: "thread.updated",
        mailboxId: data.mailboxId,
        threadIds: data.threadIds,
      })
    }
    return { ok: true }
  })
