import startHandler from "@tanstack/react-start/server-entry"
import { getSession } from "@/server/auth"
import { handleEmail } from "@/server/email/inbound"
import { handleQueue } from "@/server/queues"
import { handleScheduled } from "@/server/scheduled"

export { UserHub } from "@/server/realtime/user-hub"

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === "/api/ws") {
      const session = await getSession(request.headers)
      if (!session) return new Response("unauthorized", { status: 401 })
      const hub = env.USER_HUB.get(env.USER_HUB.idFromName(session.user.id))
      return hub.fetch(request)
    }
    return startHandler.fetch(request)
  },
  email: handleEmail,
  queue: handleQueue,
  scheduled: handleScheduled,
} satisfies ExportedHandler<Env>
