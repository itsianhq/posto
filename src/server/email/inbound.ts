import { blobKeys } from "@/server/blobs"
import type { InboundJob } from "@/server/mail/ingest"
import { resolveRecipient } from "@/server/mail/resolve"

/**
 * Email Routing entrypoint. Keep this fast: reject unknown recipients, persist the
 * raw message to R2 before acknowledging, then hand off to the inbound queue.
 */
export async function handleEmail(
  message: ForwardableEmailMessage,
  env: Env,
): Promise<void> {
  const recipient = await resolveRecipient(message.to)
  if (!recipient) {
    message.setReject("550 5.1.1 No such recipient here")
    return
  }

  const receivedAt = new Date()
  const rawKey = blobKeys.raw(receivedAt)
  const { readable, writable } = new FixedLengthStream(message.rawSize)
  await Promise.all([
    message.raw.pipeTo(writable),
    env.BLOBS.put(rawKey, readable, {
      httpMetadata: { contentType: "message/rfc822" },
      customMetadata: { envelopeFrom: message.from, envelopeTo: message.to },
    }),
  ])

  const job: InboundJob = {
    rawKey,
    mailboxId: recipient.mailboxId,
    envelopeFrom: message.from,
    envelopeTo: message.to,
    receivedAt: receivedAt.toISOString(),
  }
  await env.INBOUND_QUEUE.send(job)
}
