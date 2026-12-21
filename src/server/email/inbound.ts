export type InboundJob = {
  rawKey: string
  envelopeFrom: string
  envelopeTo: string
  receivedAt: string
}

/**
 * Email Routing entrypoint. Keep this fast: persist the raw message to R2
 * before acknowledging, then hand off to the inbound queue for parsing.
 */
export async function handleEmail(
  message: ForwardableEmailMessage,
  env: Env,
): Promise<void> {
  const receivedAt = new Date()
  const yyyy = receivedAt.getUTCFullYear()
  const mm = String(receivedAt.getUTCMonth() + 1).padStart(2, "0")
  const rawKey = `raw/${yyyy}/${mm}/${crypto.randomUUID()}.eml`

  const { readable, writable } = new FixedLengthStream(message.rawSize)
  const put = env.BLOBS.put(rawKey, readable, {
    httpMetadata: { contentType: "message/rfc822" },
    customMetadata: { envelopeFrom: message.from, envelopeTo: message.to },
  })
  await Promise.all([message.raw.pipeTo(writable), put])

  // Spike diagnostics: remember the headers of the latest inbound message.
  const pick = (name: string) => message.headers.get(name)
  await env.BLOBS.put(
    "spike/inbound/latest.json",
    JSON.stringify(
      {
        rawKey,
        envelopeFrom: message.from,
        envelopeTo: message.to,
        messageId: pick("message-id"),
        inReplyTo: pick("in-reply-to"),
        references: pick("references"),
        from: pick("from"),
        to: pick("to"),
        subject: pick("subject"),
        authenticationResults: pick("authentication-results"),
        receivedAt: receivedAt.toISOString(),
      },
      null,
      2,
    ),
  )

  const job: InboundJob = {
    rawKey,
    envelopeFrom: message.from,
    envelopeTo: message.to,
    receivedAt: receivedAt.toISOString(),
  }
  await env.INBOUND_QUEUE.send(job)
}
