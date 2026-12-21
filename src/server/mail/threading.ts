import { and, desc, eq, gt, inArray } from "drizzle-orm"
import { schema, type Db } from "@/server/db/client"

const SUBJECT_WINDOW_MS = 14 * 24 * 60 * 60 * 1000

export async function findThread(
  db: Db,
  args: {
    mailboxId: string
    inReplyTo: string | null
    references: string[]
    subjectNorm: string
    participants: string[]
    at: Date
  },
): Promise<string | null> {
  const ids = [...new Set([args.inReplyTo, ...args.references].filter(Boolean) as string[])].slice(-50)
  if (ids.length > 0) {
    const hit = await db
      .select({ threadId: schema.messages.threadId })
      .from(schema.messages)
      .where(
        and(
          eq(schema.messages.mailboxId, args.mailboxId),
          inArray(schema.messages.rfcMessageId, ids),
        ),
      )
      .limit(1)
    if (hit[0]) return hit[0].threadId
  }

  if (!args.subjectNorm) return null
  const candidates = await db
    .select({ id: schema.threads.id, participantsJson: schema.threads.participantsJson })
    .from(schema.threads)
    .where(
      and(
        eq(schema.threads.mailboxId, args.mailboxId),
        eq(schema.threads.subjectNorm, args.subjectNorm),
        gt(schema.threads.lastMessageAt, new Date(args.at.getTime() - SUBJECT_WINDOW_MS)),
      ),
    )
    .orderBy(desc(schema.threads.lastMessageAt))
    .limit(5)

  const wanted = new Set(args.participants)
  for (const c of candidates) {
    const people = JSON.parse(c.participantsJson) as string[]
    if (people.some((p) => wanted.has(p))) return c.id
  }
  return null
}

export function mergeParticipants(existingJson: string, add: string[]) {
  const set = new Set<string>(JSON.parse(existingJson) as string[])
  for (const a of add) set.add(a)
  return JSON.stringify([...set].slice(0, 50))
}
