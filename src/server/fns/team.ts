import { createServerFn } from "@tanstack/react-start"
import { and, eq, inArray } from "drizzle-orm"
import { z } from "zod"
import { getDb, schema } from "@/server/db/client"
import { AccessError, requireMailbox, requireThread, requireUser } from "@/server/mail/access"
import { pushToUser } from "@/server/push/notify"
import { notifyMailbox, notifyUsers } from "@/server/realtime/notify"

export const NOTE_MAX = 5000

/** Assigns conversations to a member of the mailbox, or clears the assignee. */
export const assignThreads = createServerFn({ method: "POST" })
  .validator(
    z.object({
      mailboxId: z.string(),
      threadIds: z.array(z.string()).min(1).max(200),
      assigneeUserId: z.string().nullable(),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    await requireMailbox(user.id, data.mailboxId)
    const db = getDb()

    if (data.assigneeUserId) {
      const member = await db.query.mailboxMembers.findFirst({
        where: and(
          eq(schema.mailboxMembers.mailboxId, data.mailboxId),
          eq(schema.mailboxMembers.userId, data.assigneeUserId),
        ),
      })
      if (!member) throw new AccessError("That person isn't a member of this mailbox.")
    }

    const scope = and(eq(schema.threads.mailboxId, data.mailboxId), inArray(schema.threads.id, data.threadIds))
    const threads = await db.query.threads.findMany({ where: scope, columns: { id: true, subject: true } })
    if (threads.length === 0) return { ok: true }
    await db.update(schema.threads).set({ assigneeUserId: data.assigneeUserId }).where(scope)

    const threadIds = threads.map((t) => t.id)
    await notifyMailbox(data.mailboxId, { type: "thread.updated", mailboxId: data.mailboxId, threadIds })
    if (data.assigneeUserId && data.assigneeUserId !== user.id) {
      await notifyUsers([data.assigneeUserId], {
        type: "thread.assigned",
        mailboxId: data.mailboxId,
        threadIds,
        by: user.name,
        subject: threads[0].subject,
        count: threads.length,
      })
      const one = threads.length === 1
      await pushToUser(data.assigneeUserId, {
        title: one ? `${user.name} assigned you a conversation` : `${user.name} assigned you ${threads.length} conversations`,
        body: threads[0].subject || "(no subject)",
        url: one ? `/mail/${data.mailboxId}/assigned/${threads[0].id}` : `/mail/${data.mailboxId}/assigned`,
        tag: `assign:${threads[0].id}`,
      }).catch((err) => console.error("push failed", err))
    }
    return { ok: true }
  })

/** Adds an internal note to a shared-inbox conversation. Notes are never emailed. */
export const addNote = createServerFn({ method: "POST" })
  .validator(z.object({ threadId: z.string(), body: z.string().trim().min(1).max(NOTE_MAX) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const { thread } = await requireThread(user.id, data.threadId)
    const db = getDb()
    const mailbox = await db.query.mailboxes.findFirst({
      where: eq(schema.mailboxes.id, thread.mailboxId),
      columns: { type: true },
    })
    if (mailbox?.type !== "shared") throw new AccessError("Notes are only available in shared inboxes.")

    const [note] = await db
      .insert(schema.notes)
      .values({ threadId: thread.id, userId: user.id, body: data.body })
      .returning({ id: schema.notes.id })
    await notifyMailbox(thread.mailboxId, {
      type: "thread.updated",
      mailboxId: thread.mailboxId,
      threadIds: [thread.id],
    })
    return { id: note.id }
  })

/** Deletes one of your own notes. */
export const deleteNote = createServerFn({ method: "POST" })
  .validator(z.object({ noteId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const db = getDb()
    const note = await db.query.notes.findFirst({ where: eq(schema.notes.id, data.noteId) })
    if (!note) return { ok: true }
    const { thread } = await requireThread(user.id, note.threadId)
    if (note.userId !== user.id) throw new AccessError("You can only delete your own notes.")
    await db.delete(schema.notes).where(eq(schema.notes.id, note.id))
    await notifyMailbox(thread.mailboxId, {
      type: "thread.updated",
      mailboxId: thread.mailboxId,
      threadIds: [thread.id],
    })
    return { ok: true }
  })
