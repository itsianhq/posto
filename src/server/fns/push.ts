import { createServerFn } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { and, eq } from "drizzle-orm"
import { z } from "zod"
import { getSession } from "@/server/auth"
import { getDb, schema } from "@/server/db/client"
import { AccessError, requireUser } from "@/server/mail/access"
import { ensureVapidKeys, pushToDevice } from "@/server/push/notify"
import { isPushEndpoint } from "@/server/push/web-push"

const endpointField = z.string().max(2048).refine(isPushEndpoint, "This browser's push service isn't supported.")

export const getPushKey = createServerFn({ method: "GET" }).handler(async () => {
  await requireUser()
  const { publicKey } = await ensureVapidKeys(new URL(getRequest().url).origin)
  return { publicKey }
})

export const savePushSubscription = createServerFn({ method: "POST" })
  .validator(
    z.object({
      endpoint: endpointField,
      p256dh: z.string().regex(/^[\w-]{87}$/),
      auth: z.string().regex(/^[\w-]{22}$/),
    }),
  )
  .handler(async ({ data }) => {
    const current = await getSession(getRequest().headers)
    if (!current) throw new AccessError("Please sign in again.")
    // A device belongs to whoever signed in on it last.
    const owner = { userId: current.user.id, sessionId: current.session.id, p256dh: data.p256dh, auth: data.auth }
    await getDb()
      .insert(schema.pushSubscriptions)
      .values({ endpoint: data.endpoint, ...owner })
      .onConflictDoUpdate({ target: schema.pushSubscriptions.endpoint, set: owner })
    return { ok: true }
  })

export const deletePushSubscription = createServerFn({ method: "POST" })
  .validator(z.object({ endpoint: endpointField }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    await getDb()
      .delete(schema.pushSubscriptions)
      .where(and(eq(schema.pushSubscriptions.endpoint, data.endpoint), eq(schema.pushSubscriptions.userId, user.id)))
    return { ok: true }
  })

export const sendTestPush = createServerFn({ method: "POST" })
  .validator(z.object({ endpoint: endpointField }))
  .handler(async ({ data }) => {
    const user = await requireUser()
    const sent = await pushToDevice(user.id, data.endpoint, {
      title: "Notifications are on",
      body: "New mail will show up here, even when Posto is closed.",
      url: "/mail",
      tag: "test",
    })
    if (sent === 0) throw new Error("The push service didn't accept the notification. Turn notifications off and on again.")
    return { ok: true }
  })
