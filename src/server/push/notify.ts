import { and, eq, inArray } from "drizzle-orm"
import { getDb, schema } from "@/server/db/client"
import { getSetting } from "@/server/settings"
import { generateVapidKeys, sendWebPush, type VapidKeys } from "@/server/push/web-push"

/** What `public/sw.js` receives. */
export type PushMessage = { title: string; body: string; url: string; tag: string }

const clip = (s: string, max: number) => (s.length > max ? `${s.slice(0, max - 1)}…` : s)

/** The keys must stay the same for good: replacing them silently breaks every subscription. */
export async function ensureVapidKeys(origin: string): Promise<VapidKeys> {
  const existing = await getSetting("push_vapid")
  if (existing) return JSON.parse(existing) as VapidKeys
  await getDb()
    .insert(schema.settings)
    .values({ key: "push_vapid", value: JSON.stringify(await generateVapidKeys(origin)) })
    .onConflictDoNothing()
  return JSON.parse((await getSetting("push_vapid"))!) as VapidKeys
}

type Subscription = typeof schema.pushSubscriptions.$inferSelect

/** Returns how many devices the push services accepted the message for. */
async function deliver(subscriptions: Subscription[], message: PushMessage): Promise<number> {
  if (subscriptions.length === 0) return 0
  const stored = await getSetting("push_vapid")
  if (!stored) return 0
  const vapid = JSON.parse(stored) as VapidKeys
  // Push services cap the encrypted payload at 4 KB.
  const payload = JSON.stringify({ ...message, title: clip(message.title, 120), body: clip(message.body, 400) })

  const results = await Promise.all(
    subscriptions.map(async (s) => {
      try {
        const res = await sendWebPush(s, payload, vapid)
        if (res.ok) return true
        // The browser unsubscribed or the app was removed from the Home Screen.
        if (res.status === 404 || res.status === 410) {
          await getDb().delete(schema.pushSubscriptions).where(eq(schema.pushSubscriptions.endpoint, s.endpoint))
        } else {
          console.error("push rejected", new URL(s.endpoint).host, res.status, await res.text())
        }
      } catch (err) {
        console.error("push failed", new URL(s.endpoint).host, err)
      }
      return false
    }),
  )
  return results.filter(Boolean).length
}

export async function pushToUser(userId: string, message: PushMessage) {
  return deliver(
    await getDb().query.pushSubscriptions.findMany({ where: eq(schema.pushSubscriptions.userId, userId) }),
    message,
  )
}

export async function pushToDevice(userId: string, endpoint: string, message: PushMessage) {
  return deliver(
    await getDb().query.pushSubscriptions.findMany({
      where: and(eq(schema.pushSubscriptions.userId, userId), eq(schema.pushSubscriptions.endpoint, endpoint)),
    }),
    message,
  )
}

export async function pushToMailbox(mailboxId: string, message: PushMessage) {
  const db = getDb()
  const members = db
    .select({ userId: schema.mailboxMembers.userId })
    .from(schema.mailboxMembers)
    .where(eq(schema.mailboxMembers.mailboxId, mailboxId))
  return deliver(
    await db.query.pushSubscriptions.findMany({ where: inArray(schema.pushSubscriptions.userId, members) }),
    message,
  )
}
