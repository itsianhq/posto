import type { InboundJob } from "@/server/email/inbound"

export async function handleQueue(
  batch: MessageBatch,
  env: Env,
): Promise<void> {
  const name = batch.queue

  if (name.endsWith("-email-events")) {
    // Spike diagnostics: keep delivery events so we can inspect their shape.
    for (const msg of batch.messages) {
      await env.BLOBS.put(
        `spike/events/${Date.now()}-${msg.id}.json`,
        JSON.stringify(msg.body, null, 2),
      )
      msg.ack()
    }
    return
  }

  if (name.endsWith("-inbound")) {
    for (const msg of batch.messages) {
      const job = msg.body as InboundJob
      console.log("inbound job", job.rawKey, job.envelopeTo)
      msg.ack()
    }
    return
  }

  if (name.endsWith("-outbound")) {
    batch.ackAll()
    return
  }

  console.warn("unknown queue", name)
  batch.ackAll()
}
