import startHandler from "@tanstack/react-start/server-entry"
import { handleEmail } from "@/server/email/inbound"
import { handleQueue } from "@/server/queues"
import { handleScheduled } from "@/server/scheduled"
import { handleSpike } from "@/server/spike"

export { UserHub } from "@/server/realtime/user-hub"

export default {
  async fetch(request, env) {
    const spike = await handleSpike(request, env)
    if (spike) return spike
    return startHandler.fetch(request)
  },
  email: handleEmail,
  queue: handleQueue,
  scheduled: handleScheduled,
} satisfies ExportedHandler<Env>
