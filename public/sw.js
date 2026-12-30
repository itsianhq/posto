// Shows push notifications. It has no fetch handler on purpose: nothing is cached, so
// Posto always loads the deployed version.
self.addEventListener("install", () => self.skipWaiting())
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))

const windows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true })

self.addEventListener("push", (event) => {
  event.waitUntil(show(event.data?.json() ?? {}))
})

async function show({ title = "New mail", body = "", url = "/mail", tag }) {
  // An open, focused window already shows a toast. Apple cancels the subscription of apps
  // that stay silent, so there it is always shown.
  const subscription = await self.registration.pushManager.getSubscription()
  const apple = subscription?.endpoint.includes(".push.apple.com/")
  if (!apple && tag !== "test" && (await windows()).some((c) => c.focused)) return

  await self.registration.showNotification(title, {
    body,
    tag,
    // Another message in the same conversation replaces the last one, but still alerts.
    renotify: Boolean(tag),
    icon: "/icon-192.png",
    badge: "/badge-96.png",
    data: { url },
  })
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(open(event.notification.data?.url ?? "/mail"))
})

async function open(url) {
  const all = await windows()
  const client = all.find((c) => c.focused) ?? all.find((c) => c.visibilityState === "visible") ?? all[0]
  if (!client) return self.clients.openWindow(url)
  await client.focus().catch(() => {})
  client.postMessage({ type: "open", url })
}
