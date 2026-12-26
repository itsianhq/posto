import startHandler from "@tanstack/react-start/server-entry"
import { and, eq } from "drizzle-orm"
import { getSession } from "@/server/auth"
import { getDb, schema } from "@/server/db/client"
import { handleEmail } from "@/server/email/inbound"
import { handleQueue } from "@/server/queues"
import { handleScheduled } from "@/server/scheduled"

export { UserHub } from "@/server/realtime/user-hub"
export { MailboxPresence } from "@/server/realtime/mailbox-presence"

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === "/api/ws") {
      const session = await getSession(request.headers)
      if (!session) return new Response("unauthorized", { status: 401 })
      const hub = env.USER_HUB.get(env.USER_HUB.idFromName(session.user.id))
      return hub.fetch(request)
    }
    if (url.pathname === "/api/presence") {
      const session = await getSession(request.headers)
      if (!session) return new Response("unauthorized", { status: 401 })
      const mailboxId = url.searchParams.get("mailboxId") ?? ""
      const member = await getDb(env.DB).query.mailboxMembers.findFirst({
        where: and(
          eq(schema.mailboxMembers.mailboxId, mailboxId),
          eq(schema.mailboxMembers.userId, session.user.id),
        ),
        columns: { userId: true },
      })
      if (!member) return new Response("forbidden", { status: 403 })
      const headers = new Headers(request.headers)
      headers.set("x-posto-user-id", session.user.id)
      headers.set("x-posto-user-name", encodeURIComponent(session.user.name))
      const room = env.MAILBOX_PRESENCE.get(env.MAILBOX_PRESENCE.idFromName(mailboxId))
      return room.fetch(new Request(request.url, { headers }))
    }
    return startHandler.fetch(request)
  },
  email: handleEmail,
  queue: handleQueue,
  scheduled: handleScheduled,
} satisfies ExportedHandler<Env>
