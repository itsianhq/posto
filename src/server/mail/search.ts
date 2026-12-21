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

/** Turns free text into an FTS5 query of quoted prefix terms, so user input can't inject syntax. */
export function toFtsQuery(input: string) {
  const terms = input
    .toLowerCase()
    .match(/[\p{L}\p{N}][\p{L}\p{N}._@'-]*/gu)
  if (!terms) return null
  return terms
    .slice(0, 12)
    .map((t) => `"${t.replace(/"/g, "")}"*`)
    .join(" ")
}
