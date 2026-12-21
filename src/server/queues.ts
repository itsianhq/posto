import { handleDeliveryEvent } from "@/server/mail/delivery-events"
import { ingestInbound, type InboundJob } from "@/server/mail/ingest"

export async function handleQueue(batch: MessageBatch, _env: Env): Promise<void> {
  const name = batch.queue

  if (name.endsWith("-inbound")) {
    for (const msg of batch.messages) {
      try {
        await ingestInbound(msg.body as InboundJob)
        msg.ack()
      } catch (err) {
        console.error("inbound failed", (msg.body as InboundJob).rawKey, err)
        msg.retry({ delaySeconds: Math.min(60 * 2 ** msg.attempts, 3600) })
      }
    }
    return
  }

  if (name.endsWith("-email-events")) {
    for (const msg of batch.messages) {
      try {
        await handleDeliveryEvent(msg.body)
        msg.ack()
      } catch (err) {
        console.error("delivery event failed", err)
        msg.retry()
      }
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
