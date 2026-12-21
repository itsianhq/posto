import { getRequest } from "@tanstack/react-start/server"
import { and, eq } from "drizzle-orm"
import { getSession } from "@/server/auth"
import { getDb, schema } from "@/server/db/client"

export class AccessError extends Error {}

export async function requireUser() {
  const session = await getSession(getRequest().headers)
  if (!session) throw new AccessError("Please sign in again.")
  return session.user
}

export async function requireMailbox(userId: string, mailboxId: string) {
  const member = await getDb().query.mailboxMembers.findFirst({
    where: and(
      eq(schema.mailboxMembers.mailboxId, mailboxId),
      eq(schema.mailboxMembers.userId, userId),
    ),
  })
  if (!member) throw new AccessError("You don't have access to this mailbox.")
  return member
}

export async function requireThread(userId: string, threadId: string) {
  const thread = await getDb().query.threads.findFirst({
    where: eq(schema.threads.id, threadId),
  })
  if (!thread) throw new AccessError("Conversation not found.")
  const member = await requireMailbox(userId, thread.mailboxId)
  return { thread, member }
}

export async function requireAdminUser() {
  const user = await requireUser()
  if (user.role !== "admin") throw new AccessError("Admin access required.")
  return user
}
