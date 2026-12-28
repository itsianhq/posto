import { createServerFn } from "@tanstack/react-start"
import { and, asc, eq, gt, inArray, ne, sql } from "drizzle-orm"
import { z } from "zod"
import { getBlobText } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"
import { requireMailbox, requireThread, requireUser } from "@/server/mail/access"
import type { EmailAddress } from "@/server/mail/address"
import { referencedCids, sanitizeEmailHtml } from "@/server/mail/render"
import { searchConditions, viewCondition } from "@/server/mail/thread-filters"
import { deleteThreadsForever } from "@/server/mail/delete"
import { discardDraftsInThreads } from "@/server/mail/drafts"
import { notifyMailbox } from "@/server/realtime/notify"
import { FOLDERS, VIEWS, type Folder, type View } from "@/lib/mail-views"
import type { LabelInfo } from "@/lib/labels"
import { isEmptySearch, parseSearch } from "@/lib/search-query"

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
    assigned: number
  }>(sql`
    SELECT m.id, m.local_part AS localPart, d.name AS domain, m.display_name AS displayName,
           m.type, mm.role, mm.can_send AS canSend,
           (SELECT count(*) FROM threads t
              LEFT JOIN thread_reads r ON r.thread_id = t.id AND r.user_id = ${user.id}
             WHERE t.mailbox_id = m.id AND t.folder = 'inbox'
               AND (r.read_at IS NULL OR r.read_at < t.last_message_at)) AS unread,
           (SELECT count(*) FROM messages x JOIN threads xt ON xt.id = x.thread_id
             WHERE x.mailbox_id = m.id AND x.is_draft = 1 AND x.created_by = ${user.id}
               AND (xt.message_count = 0 OR xt.folder NOT IN ('trash', 'spam'))) AS drafts,
           (SELECT count(*) FROM threads a WHERE a.mailbox_id = m.id AND a.assignee_user_id = ${user.id}
               AND a.folder NOT IN ('trash', 'spam') AND coalesce(a.status, 'open') = 'open') AS assigned
      FROM mailbox_members mm
      JOIN mailboxes m ON m.id = mm.mailbox_id
      JOIN domains d ON d.id = m.domain_id
     WHERE mm.user_id = ${user.id}
     ORDER BY m.type = 'shared', d.name, m.local_part
  `)
  const [memberRows, labelRows] = await Promise.all([
    db.all<{ mailboxId: string; id: string; name: string; email: string }>(sql`
      SELECT mm.mailbox_id AS mailboxId, u.id, u.name, u.email
        FROM mailbox_members mm JOIN user u ON u.id = mm.user_id
       WHERE mm.mailbox_id IN (SELECT mailbox_id FROM mailbox_members WHERE user_id = ${user.id})
         AND coalesce(u.banned, 0) = 0
       ORDER BY u.name COLLATE NOCASE
    `),
    db.all<{ mailboxId: string; id: string; name: string; color: string }>(sql`
      SELECT l.mailbox_id AS mailboxId, l.id, l.name, l.color FROM labels l
       WHERE l.mailbox_id IN (SELECT mailbox_id FROM mailbox_members WHERE user_id = ${user.id})
       ORDER BY l.name COLLATE NOCASE
    `),
  ])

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
      assigned: r.assigned,
      members: memberRows
        .filter((u) => u.mailboxId === r.id)
        .map((u) => ({ id: u.id, name: u.name, email: u.email })),
      labels: labelRows
        .filter((l) => l.mailboxId === r.id)
        .map((l): LabelInfo => ({ id: l.id, name: l.name, color: l.color })),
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
  assigneeId: string | null
  assigneeName: string | null
  hasDraft: boolean
  labels: LabelInfo[]
}

const PAGE = 50

export const listThreads = createServerFn({ method: "GET" })
  .validator(listInput)
  .handler(async ({ data }) => {
    const user = await requireUser()
    await requireMailbox(user.id, data.mailboxId)
    const db = getDb()

    const where = [sql`t.mailbox_id = ${data.mailboxId}`]
    // A search spans the whole mailbox (except trash and spam unless `in:` says so).
    const parsed = data.q ? parseSearch(data.q) : null
    if (parsed && !isEmptySearch(parsed)) {
      const conditions = searchConditions(parsed, { mailboxId: data.mailboxId, userId: user.id })
      if (!conditions) return { threads: [] as ThreadSummary[], nextBefore: null }
      where.push(...conditions)
    } else {
      where.push(viewCondition(data.view, user.id))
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
      assigneeId: string | null
      assigneeName: string | null
      readAt: number | null
      senders: string | null
      hasDraft: number
      labels: string | null
    }>(sql`
      SELECT t.id, t.subject, t.snippet, t.message_count AS messageCount, t.last_message_at AS lastMessageAt,
             t.starred, t.has_attachments AS hasAttachments, t.folder, t.status,
             t.assignee_user_id AS assigneeId, u.name AS assigneeName, r.read_at AS readAt,
             (SELECT json_group_array(s) FROM (
                SELECT COALESCE(NULLIF(json_extract(m.from_json, '$.name'), ''), json_extract(m.from_json, '$.address')) AS s
                  FROM messages m WHERE m.thread_id = t.id AND m.is_draft = 0
                 GROUP BY s ORDER BY max(m.created_at) LIMIT 3)) AS senders,
             EXISTS (SELECT 1 FROM messages d WHERE d.thread_id = t.id AND d.is_draft = 1 AND d.created_by = ${user.id}) AS hasDraft,
             (SELECT json_group_array(json_object('id', l.id, 'name', l.name, 'color', l.color))
                FROM (SELECT l.* FROM thread_labels tl JOIN labels l ON l.id = tl.label_id
                       WHERE tl.thread_id = t.id ORDER BY l.name COLLATE NOCASE) l) AS labels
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
      // An unsent draft has no messages to read.
      unread: r.messageCount > 0 && (r.readAt === null || r.readAt < r.lastMessageAt),
      starred: Boolean(r.starred),
      hasAttachments: Boolean(r.hasAttachments),
      folder: r.folder,
      status: r.status,
      assigneeId: r.assigneeId,
      assigneeName: r.assigneeName,
      hasDraft: Boolean(r.hasDraft),
      labels: JSON.parse(r.labels ?? "[]") as LabelInfo[],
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

export type NoteView = {
  id: string
  body: string
  date: number
  author: { id: string; name: string } | null
  mine: boolean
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
      const shown = referencedCids(rawHtml)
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
          .filter((a) => !(a.contentId && shown.has(a.contentId)))
          .map((a) => ({ id: a.id, filename: a.filename, mime: a.mime, size: a.size, inline: a.inline })),
        auth: { spf: m.authSpf, dkim: m.authDkim, dmarc: m.authDmarc },
        deliveryStatus: m.deliveryStatus,
        deliveryDetail: m.deliveryDetail,
        rfcMessageId: m.rfcMessageId,
      })
    }

    const [assignee, mailbox, noteRows, labelRows] = await Promise.all([
      thread.assigneeUserId
        ? db.query.user.findFirst({ where: eq(schema.user.id, thread.assigneeUserId) })
        : Promise.resolve(undefined),
      db.query.mailboxes.findFirst({ where: eq(schema.mailboxes.id, thread.mailboxId), columns: { type: true } }),
      db.all<{ id: string; body: string; createdAt: number; userId: string | null; userName: string | null }>(sql`
        SELECT n.id, n.body, n.created_at AS createdAt, n.user_id AS userId, u.name AS userName
          FROM notes n LEFT JOIN user u ON u.id = n.user_id
         WHERE n.thread_id = ${thread.id}
         ORDER BY n.created_at
      `),
      db.all<LabelInfo>(sql`
        SELECT l.id, l.name, l.color FROM thread_labels tl JOIN labels l ON l.id = tl.label_id
         WHERE tl.thread_id = ${thread.id} ORDER BY l.name COLLATE NOCASE
      `),
    ])

    const notes: NoteView[] = noteRows.map((n) => ({
      id: n.id,
      body: n.body,
      date: n.createdAt,
      author: n.userId ? { id: n.userId, name: n.userName ?? "Former teammate" } : null,
      mine: n.userId === user.id,
    }))

    return {
      thread: {
        id: thread.id,
        mailboxId: thread.mailboxId,
        subject: thread.subject,
        folder: thread.folder,
        starred: thread.starred,
        status: thread.status,
        assignee: assignee ? { id: assignee.id, name: assignee.name } : null,
        shared: mailbox?.type === "shared",
        labels: labelRows,
      },
      messages: views,
      notes,
      draftIds: myDraftIds,
    }
  })

/**
 * Marks an open conversation as read. Separate from getThread because links preload
 * on hover, and hovering a conversation must not mark it read.
 */
export const markThreadRead = createServerFn({ method: "POST" })
  .validator(z.object({ threadId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { thread } = await requireThread(user.id, data.threadId)
    const db = getDb()
    const read = await db.query.threadReads.findFirst({
      where: and(eq(schema.threadReads.threadId, thread.id), eq(schema.threadReads.userId, user.id)),
    })
    if (read && read.readAt >= thread.lastMessageAt) return { changed: false }
    const readAt = new Date()
    await db
      .insert(schema.threadReads)
      .values({ threadId: thread.id, userId: user.id, readAt })
      .onConflictDoUpdate({
        target: [schema.threadReads.threadId, schema.threadReads.userId],
        set: { readAt },
      })
    return { changed: true }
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
  "discard_drafts",
  "close",
  "reopen",
] as const
export type ThreadAction = (typeof ACTIONS)[number]

/** Where each move action puts a conversation. */
const MOVES: Partial<Record<ThreadAction, Folder>> = {
  archive: "archive",
  inbox: "inbox",
  not_spam: "inbox",
  trash: "trash",
  spam: "spam",
}

/** What an undo needs: where the conversations went, and where each one came from. */
export type ThreadMove = { to: Folder; from: Array<{ threadId: string; folder: Folder }> }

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
    const drafts = { userId: user.id, mailboxId: data.mailboxId, threadIds: data.threadIds }
    let discardedDraftIds: string[] = []
    let move: ThreadMove | null = null

    const to = MOVES[data.action]
    if (to) {
      // Threads that only hold an unsent draft stay in "drafts"; no other folder lists them.
      const movable = and(scope, gt(schema.threads.messageCount, 0), ne(schema.threads.folder, to))
      const from = await db
        .select({ threadId: schema.threads.id, folder: schema.threads.folder })
        .from(schema.threads)
        .where(movable)
      await db.update(schema.threads).set({ folder: to }).where(movable)
      if (from.length > 0) move = { to, from }
    }

    switch (data.action) {
      case "trash":
        discardedDraftIds = await discardDraftsInThreads({ ...drafts, unsentOnly: true })
        break
      case "discard_drafts":
        discardedDraftIds = await discardDraftsInThreads(drafts)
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

    // Read state and drafts are private to this user, so teammates don't need to refresh.
    if (data.action !== "read" && data.action !== "unread" && data.action !== "discard_drafts") {
      await notifyMailbox(data.mailboxId, {
        type: "thread.updated",
        mailboxId: data.mailboxId,
        threadIds: data.threadIds,
      })
    }
    return { ok: true, discardedDraftIds, move }
  })

/** Undoes a move. Conversations that have moved again since then are left where they are. */
export const undoThreadMove = createServerFn({ method: "POST" })
  .validator(
    z.object({
      mailboxId: z.string(),
      to: z.enum(FOLDERS),
      from: z.array(z.object({ threadId: z.string(), folder: z.enum(FOLDERS) })).min(1).max(200),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    await requireMailbox(user.id, data.mailboxId)
    const db = getDb()
    for (const folder of new Set(data.from.map((f) => f.folder))) {
      await db
        .update(schema.threads)
        .set({ folder })
        .where(
          and(
            eq(schema.threads.mailboxId, data.mailboxId),
            eq(schema.threads.folder, data.to),
            gt(schema.threads.messageCount, 0),
            inArray(
              schema.threads.id,
              data.from.filter((f) => f.folder === folder).map((f) => f.threadId),
            ),
          ),
        )
    }
    await notifyMailbox(data.mailboxId, {
      type: "thread.updated",
      mailboxId: data.mailboxId,
      threadIds: data.from.map((f) => f.threadId),
    })
    return { ok: true }
  })
