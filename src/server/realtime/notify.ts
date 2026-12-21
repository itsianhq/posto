import { env } from "cloudflare:workers"
import { eq } from "drizzle-orm"
import { getDb, schema } from "@/server/db/client"
import type { HubEvent } from "@/server/realtime/user-hub"

export async function notifyUsers(userIds: string[], event: HubEvent) {
  await Promise.allSettled(
    userIds.map((id) => env.USER_HUB.get(env.USER_HUB.idFromName(id)).notify(event)),
  )
}

export async function notifyMailbox(mailboxId: string, event: HubEvent) {
  const members = await getDb()
    .select({ userId: schema.mailboxMembers.userId })
    .from(schema.mailboxMembers)
    .where(eq(schema.mailboxMembers.mailboxId, mailboxId))
  await notifyUsers(
    members.map((m) => m.userId),
    event,
  )
}
