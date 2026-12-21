import { and, eq } from "drizzle-orm"
import { getDb, schema } from "@/server/db/client"
import { notifyMailbox } from "@/server/realtime/notify"

type DeliveryStatus = NonNullable<(typeof schema.messages.$inferSelect)["deliveryStatus"]>

const STATUS: Record<string, DeliveryStatus> = {
  delivered: "delivered",
  deferred: "deferred",
  bounced: "bounced",
  failed: "failed",
  rejected: "rejected",
  complained: "complained",
}

const TERMINAL_RANK: Record<DeliveryStatus, number> = {
  queued: 0,
  sending: 0,
  sent: 1,
  deferred: 2,
  delivered: 3,
  complained: 4,
  rejected: 5,
  failed: 5,
  bounced: 5,
}

function pick(obj: unknown, ...paths: string[][]): string | undefined {
  for (const path of paths) {
    let cur: unknown = obj
    for (const key of path) cur = (cur as Record<string, unknown> | undefined)?.[key]
    if (typeof cur === "string" && cur) return cur
  }
  return undefined
}

export async function handleDeliveryEvent(body: unknown) {
  // The payload shape is not final in the docs yet; log it so it can be checked in Workers Logs.
  console.log("email event", JSON.stringify(body).slice(0, 2000))

  const type = pick(body, ["type"], ["eventType"], ["event"]) ?? ""
  const status = STATUS[type.split(".").pop() ?? ""]
  const rawId = pick(body, ["messageId"], ["payload", "messageId"], ["data", "messageId"], ["message", "id"])
  if (!status || !rawId) return
  const messageId = rawId.startsWith("<") ? rawId : `<${rawId}>`
  const detail = pick(body, ["delivery", "diagnostic"], ["delivery", "status"], ["reason"]) ?? null

  const db = getDb()
  const rows = await db
    .select({
      id: schema.messages.id,
      threadId: schema.messages.threadId,
      mailboxId: schema.messages.mailboxId,
      deliveryStatus: schema.messages.deliveryStatus,
    })
    .from(schema.messages)
    .where(and(eq(schema.messages.rfcMessageId, messageId), eq(schema.messages.direction, "out")))

  for (const row of rows) {
    const current = row.deliveryStatus ?? "sent"
    if (TERMINAL_RANK[status] < TERMINAL_RANK[current]) continue
    await db
      .update(schema.messages)
      .set({ deliveryStatus: status, deliveryDetail: detail })
      .where(eq(schema.messages.id, row.id))
    await notifyMailbox(row.mailboxId, {
      type: "message.status",
      mailboxId: row.mailboxId,
      threadId: row.threadId,
      messageId: row.id,
      status,
    })
  }
}
