import { sql, type SQL } from "drizzle-orm"
import type { View } from "@/lib/mail-views"
import type { ParsedSearch } from "@/lib/search-query"
import { buildFtsQuery } from "@/server/mail/search"

/*
 * WHERE fragments for the thread list. They assume the list query's aliases:
 *   t = threads, r = thread_reads (for the current user, LEFT JOINed).
 */

const UNREAD = sql`(r.read_at IS NULL OR r.read_at < t.last_message_at)`
const NOT_BIN = sql`t.folder NOT IN ('trash', 'spam')`

export function viewCondition(view: View, userId: string): SQL {
  switch (view) {
    case "starred":
      return sql`t.starred = 1 AND ${NOT_BIN}`
    case "assigned":
      return sql`t.assignee_user_id = ${userId} AND ${NOT_BIN}`
    case "drafts":
      return sql`EXISTS (SELECT 1 FROM messages d WHERE d.thread_id = t.id AND d.is_draft = 1 AND d.created_by = ${userId})
                 AND (t.message_count = 0 OR ${NOT_BIN})`
    case "sent":
      return sql`EXISTS (SELECT 1 FROM messages s WHERE s.thread_id = t.id AND s.direction = 'out' AND s.is_draft = 0) AND ${NOT_BIN}`
    default:
      return sql`t.folder = ${view} AND t.message_count > 0`
  }
}

/**
 * Turns a parsed search into WHERE fragments. Returns null when the query can't match
 * anything (for example, text that has no searchable characters).
 */
export function searchConditions(p: ParsedSearch, ctx: { mailboxId: string; userId: string }): SQL[] | null {
  const where: SQL[] = []

  if (p.in === null) where.push(sql`${NOT_BIN} AND t.message_count > 0`)
  else if (p.in === "anywhere") where.push(sql`t.message_count > 0`)
  else where.push(viewCondition(p.in, ctx.userId))

  const wantsFts = p.text.length + p.from.length + p.to.length + p.subject.length > 0
  const fts = buildFtsQuery(p)
  if (wantsFts && !fts) return null
  if (fts) {
    where.push(sql`t.id IN (SELECT m.thread_id FROM messages_fts f JOIN messages m ON m.id = f.message_id
                             WHERE f.mailbox_id = ${ctx.mailboxId} AND messages_fts MATCH ${fts})`)
  }

  for (const is of p.is) {
    if (is === "unread") where.push(UNREAD)
    else if (is === "read") where.push(sql`NOT ${UNREAD}`)
    else if (is === "starred") where.push(sql`t.starred = 1`)
    else if (is === "unstarred") where.push(sql`t.starred = 0`)
    else if (is === "open") where.push(sql`t.status = 'open'`)
    else if (is === "closed") where.push(sql`t.status = 'closed'`)
    else if (is === "assigned") where.push(sql`t.assignee_user_id IS NOT NULL`)
    else where.push(sql`t.assignee_user_id IS NULL`)
  }

  for (const has of p.has) {
    if (has === "attachment") where.push(sql`t.has_attachments = 1`)
    else where.push(sql`EXISTS (SELECT 1 FROM notes n WHERE n.thread_id = t.id)`)
  }

  for (const name of p.labels) {
    where.push(sql`EXISTS (SELECT 1 FROM thread_labels tl JOIN labels l ON l.id = tl.label_id
                            WHERE tl.thread_id = t.id AND l.name = ${name} COLLATE NOCASE)`)
  }

  for (const who of p.assignee) {
    if (who === "me") where.push(sql`t.assignee_user_id = ${ctx.userId}`)
    else if (who === "none") where.push(sql`t.assignee_user_id IS NULL`)
    else {
      where.push(sql`t.assignee_user_id IN (SELECT u.id FROM user u
                      WHERE instr(lower(u.name), ${who}) > 0 OR instr(lower(u.email), ${who}) = 1)`)
    }
  }

  if (p.after !== null || p.before !== null) {
    const date = sql`coalesce(dm.sent_at, dm.received_at, dm.created_at)`
    const bounds: SQL[] = []
    if (p.after !== null) bounds.push(sql`${date} >= ${p.after}`)
    if (p.before !== null) bounds.push(sql`${date} < ${p.before}`)
    where.push(sql`EXISTS (SELECT 1 FROM messages dm WHERE dm.thread_id = t.id AND dm.is_draft = 0
                            AND ${sql.join(bounds, sql` AND `)})`)
  }

  return where
}
