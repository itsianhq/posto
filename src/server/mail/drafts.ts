import { and, eq, inArray } from "drizzle-orm"
import { deleteBlobs } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"

/** Deletes a draft, plus its thread if the thread never held anything else. */
export async function discardDraft(draft: { id: string; threadId: string }) {
  const db = getDb()
  const atts = await db.query.attachments.findMany({ where: eq(schema.attachments.messageId, draft.id) })
  await db.delete(schema.messages).where(eq(schema.messages.id, draft.id))
  await db
    .delete(schema.threads)
    .where(and(eq(schema.threads.id, draft.threadId), eq(schema.threads.messageCount, 0)))
  await deleteBlobs(atts.map((a) => a.blobKey))
}

/**
 * Discards the user's own drafts in these threads and returns their ids. With
 * `unsentOnly`, reply drafts inside real conversations are left alone.
 */
export async function discardDraftsInThreads(opts: {
  userId: string
  mailboxId: string
  threadIds: string[]
  unsentOnly?: boolean
}) {
  const drafts = await getDb()
    .select({ id: schema.messages.id, threadId: schema.messages.threadId })
    .from(schema.messages)
    .innerJoin(schema.threads, eq(schema.threads.id, schema.messages.threadId))
    .where(
      and(
        eq(schema.threads.mailboxId, opts.mailboxId),
        inArray(schema.threads.id, opts.threadIds),
        eq(schema.messages.isDraft, true),
        eq(schema.messages.createdBy, opts.userId),
        opts.unsentOnly ? eq(schema.threads.messageCount, 0) : undefined,
      ),
    )
  for (const d of drafts) await discardDraft(d)
  return drafts.map((d) => d.id)
}
