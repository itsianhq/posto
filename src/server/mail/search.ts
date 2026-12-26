import { sql } from "drizzle-orm"
import type { Db } from "@/server/db/client"

export async function indexMessage(
  db: Db,
  doc: {
    messageId: string
    mailboxId: string
    subject: string
    sender: string
    recipients: string
    body: string
  },
) {
  await db.run(sql`
    INSERT INTO messages_fts (message_id, mailbox_id, subject, sender, recipients, body)
    VALUES (${doc.messageId}, ${doc.mailboxId}, ${doc.subject}, ${doc.sender}, ${doc.recipients}, ${doc.body})
  `)
}

export async function unindexMessages(db: Db, messageIds: string[]) {
  for (let i = 0; i < messageIds.length; i += 50) {
    const chunk = messageIds.slice(i, i + 50)
    await db.run(sql`DELETE FROM messages_fts WHERE message_id IN (${sql.join(chunk, sql`, `)})`)
  }
}

/** Splits free text into quoted FTS5 prefix terms, so user input can't inject syntax. */
export function ftsTerms(input: string): string[] {
  const terms = input.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}._@'-]*/gu)
  return (terms ?? []).slice(0, 12).map((t) => `"${t.replace(/"/g, "")}"*`)
}

/** Turns free text into an FTS5 query of quoted prefix terms. */
export function toFtsQuery(input: string) {
  const terms = ftsTerms(input)
  return terms.length ? terms.join(" ") : null
}

const FTS_COLUMNS = { from: "sender", to: "recipients", subject: "subject" } as const

/**
 * Builds one FTS5 MATCH expression from free text plus column filters. Every part must
 * match the same message. Returns null when nothing searchable remains.
 */
export function buildFtsQuery(parts: { text: string[]; from: string[]; to: string[]; subject: string[] }) {
  const clauses: string[] = []
  const text = ftsTerms(parts.text.join(" "))
  if (text.length) clauses.push(`(${text.join(" ")})`)
  for (const key of ["from", "to", "subject"] as const) {
    for (const value of parts[key]) {
      const terms = ftsTerms(value)
      if (terms.length) clauses.push(`${FTS_COLUMNS[key]} : (${terms.join(" ")})`)
    }
  }
  return clauses.length ? clauses.slice(0, 16).join(" AND ") : null
}
