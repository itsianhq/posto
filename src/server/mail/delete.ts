import { and, eq, inArray } from "drizzle-orm"
import { deleteBlobs } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"
import { unindexMessages } from "@/server/mail/search"

export async function deleteThreadsForever(mailboxId: string, threadIds: string[]) {
  const db = getDb()
  const threads = await db
    .select({ id: schema.threads.id })
    .from(schema.threads)
    .where(
      and(
        eq(schema.threads.mailboxId, mailboxId),
        inArray(schema.threads.id, threadIds),
        inArray(schema.threads.folder, ["trash", "spam"]),
      ),
    )
  if (threads.length === 0) return
  const ids = threads.map((t) => t.id)
  const msgs = await db
    .select({
      id: schema.messages.id,
      raw: schema.messages.rawBlobKey,
      text: schema.messages.textBlobKey,
      html: schema.messages.htmlBlobKey,
    })
    .from(schema.messages)
    .where(inArray(schema.messages.threadId, ids))
  const atts = msgs.length
    ? await db
        .select({ key: schema.attachments.blobKey })
        .from(schema.attachments)
        .where(
          inArray(
            schema.attachments.messageId,
            msgs.map((m) => m.id),
          ),
        )
    : []

  await unindexMessages(
    db,
    msgs.map((m) => m.id),
  )
  await db.delete(schema.threads).where(inArray(schema.threads.id, ids))

  const keys = [
    ...msgs.flatMap((m) => [m.text, m.html]),
    ...atts.map((a) => a.key),
  ].filter(Boolean) as string[]
  // Raw blobs can be shared by copies of one message in several mailboxes.
  const rawKeys = msgs.map((m) => m.raw).filter(Boolean) as string[]
  const stillUsed = rawKeys.length
    ? await db
        .select({ raw: schema.messages.rawBlobKey })
        .from(schema.messages)
        .where(inArray(schema.messages.rawBlobKey, rawKeys))
    : []
  const used = new Set(stillUsed.map((r) => r.raw))
  for (let i = 0; i < keys.length; i += 900) await deleteBlobs(keys.slice(i, i + 900))
  await deleteBlobs(rawKeys.filter((k) => !used.has(k)))
}
