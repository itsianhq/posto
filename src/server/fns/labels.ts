import { createServerFn } from "@tanstack/react-start"
import { and, eq, inArray, ne, sql } from "drizzle-orm"
import { z } from "zod"
import { getDb, schema } from "@/server/db/client"
import { AccessError, requireMailbox, requireUser } from "@/server/mail/access"
import { notifyMailbox } from "@/server/realtime/notify"
import { LABEL_COLORS, labelNameField } from "@/lib/labels"

async function ensureUniqueName(mailboxId: string, name: string, exceptId?: string) {
  const clash = await getDb().query.labels.findFirst({
    where: and(
      eq(schema.labels.mailboxId, mailboxId),
      sql`${schema.labels.name} = ${name} COLLATE NOCASE`,
      exceptId ? ne(schema.labels.id, exceptId) : undefined,
    ),
    columns: { id: true },
  })
  if (clash) throw new Error(`There's already a label called "${name}".`)
}

async function requireLabel(userId: string, labelId: string) {
  const label = await getDb().query.labels.findFirst({ where: eq(schema.labels.id, labelId) })
  if (!label) throw new AccessError("Label not found.")
  await requireMailbox(userId, label.mailboxId)
  return label
}

/** Labels belong to a mailbox, so everyone in a shared inbox sees the same set. */
export const createLabel = createServerFn({ method: "POST" })
  .validator(z.object({ mailboxId: z.string(), name: labelNameField, color: z.enum(LABEL_COLORS) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    await requireMailbox(user.id, data.mailboxId)
    await ensureUniqueName(data.mailboxId, data.name)
    const [label] = await getDb()
      .insert(schema.labels)
      .values({ mailboxId: data.mailboxId, name: data.name, color: data.color })
      .returning()
    await notifyMailbox(data.mailboxId, { type: "thread.updated", mailboxId: data.mailboxId, threadIds: [] })
    return { id: label.id, name: label.name, color: label.color }
  })

export const updateLabel = createServerFn({ method: "POST" })
  .validator(z.object({ labelId: z.string(), name: labelNameField, color: z.enum(LABEL_COLORS) }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const label = await requireLabel(user.id, data.labelId)
    await ensureUniqueName(label.mailboxId, data.name, label.id)
    await getDb()
      .update(schema.labels)
      .set({ name: data.name, color: data.color })
      .where(eq(schema.labels.id, label.id))
    await notifyMailbox(label.mailboxId, { type: "thread.updated", mailboxId: label.mailboxId, threadIds: [] })
    return { ok: true }
  })

export const deleteLabel = createServerFn({ method: "POST" })
  .validator(z.object({ labelId: z.string() }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const label = await requireLabel(user.id, data.labelId)
    await getDb().delete(schema.labels).where(eq(schema.labels.id, label.id))
    await notifyMailbox(label.mailboxId, { type: "thread.updated", mailboxId: label.mailboxId, threadIds: [] })
    return { ok: true }
  })

/** Adds and removes labels on conversations in one mailbox. */
export const setThreadLabels = createServerFn({ method: "POST" })
  .validator(
    z.object({
      mailboxId: z.string(),
      threadIds: z.array(z.string()).min(1).max(200),
      add: z.array(z.string()).max(50).default([]),
      remove: z.array(z.string()).max(50).default([]),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    await requireMailbox(user.id, data.mailboxId)
    const db = getDb()

    const labelIds = [...new Set([...data.add, ...data.remove])]
    if (labelIds.length === 0) return { ok: true }
    const owned = await db.query.labels.findMany({
      where: and(eq(schema.labels.mailboxId, data.mailboxId), inArray(schema.labels.id, labelIds)),
      columns: { id: true },
    })
    if (owned.length !== labelIds.length) throw new AccessError("Label not found.")
    const threads = await db.query.threads.findMany({
      where: and(eq(schema.threads.mailboxId, data.mailboxId), inArray(schema.threads.id, data.threadIds)),
      columns: { id: true },
    })
    const threadIds = threads.map((t) => t.id)
    if (threadIds.length === 0) return { ok: true }

    if (data.remove.length) {
      await db
        .delete(schema.threadLabels)
        .where(and(inArray(schema.threadLabels.threadId, threadIds), inArray(schema.threadLabels.labelId, data.remove)))
    }
    const rows = threadIds.flatMap((threadId) => data.add.map((labelId) => ({ threadId, labelId })))
    // D1 caps bound parameters per statement, so insert in chunks.
    for (let i = 0; i < rows.length; i += 40) {
      await db.insert(schema.threadLabels).values(rows.slice(i, i + 40)).onConflictDoNothing()
    }

    await notifyMailbox(data.mailboxId, { type: "thread.updated", mailboxId: data.mailboxId, threadIds })
    return { ok: true }
  })
