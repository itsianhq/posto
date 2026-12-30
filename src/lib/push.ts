import { deletePushSubscription, getPushKey, savePushSubscription } from "@/server/fns/push"

export type PushState =
  /** iPhone and iPad only allow push for apps on the Home Screen. */
  | "needs-install"
  | "unsupported"
  | "blocked"
  | "off"
  | "on"

const SW_URL = "/sw.js"

export function isInstalled() {
  return matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true
}

// iPadOS calls itself a Mac, but no Mac has a touch screen.
const isIos = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)

const isSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window

async function currentSubscription() {
  if (!isSupported()) return null
  const registration = await navigator.serviceWorker.getRegistration(SW_URL)
  return (await registration?.pushManager.getSubscription()) ?? null
}

export async function getPushState(): Promise<PushState> {
  if (!isSupported()) return isIos() && !isInstalled() ? "needs-install" : "unsupported"
  if (Notification.permission === "denied") return "blocked"
  return Notification.permission === "granted" && (await currentSubscription()) ? "on" : "off"
}

function toBase64url(buf: ArrayBuffer | null) {
  return btoa(String.fromCharCode(...new Uint8Array(buf ?? new ArrayBuffer(0))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")
}

async function save(subscription: PushSubscription) {
  await savePushSubscription({
    data: {
      endpoint: subscription.endpoint,
      p256dh: toBase64url(subscription.getKey("p256dh")),
      auth: toBase64url(subscription.getKey("auth")),
    },
  })
}

/** Call from a click: browsers only show the permission question after a tap. */
export async function enablePush(): Promise<PushState> {
  // First, before any other await, or Safari no longer counts it as part of the tap.
  const permission = await Notification.requestPermission()
  if (permission !== "granted") return permission === "denied" ? "blocked" : "off"

  await navigator.serviceWorker.register(SW_URL)
  const registration = await navigator.serviceWorker.ready
  const { publicKey } = await getPushKey()

  let subscription = await registration.pushManager.getSubscription()
  if (subscription && toBase64url(subscription.options.applicationServerKey) !== publicKey) {
    // Left over from an earlier install of this server, so it can't be used any more.
    await subscription.unsubscribe()
    subscription = null
  }
  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey })
  await save(subscription)
  return "on"
}

export async function disablePush() {
  const subscription = await currentSubscription()
  if (!subscription) return
  await Promise.all([
    subscription.unsubscribe(),
    deletePushSubscription({ data: { endpoint: subscription.endpoint } }),
  ])
}

export async function syncPush() {
  const subscription = await currentSubscription()
  if (subscription && Notification.permission === "granted") await save(subscription)
}

export async function currentEndpoint() {
  return (await currentSubscription())?.endpoint ?? null
}

/** The service worker focuses an open window and asks it to show the conversation. */
export function listenForNotificationClicks(open: (url: string) => void) {
  if (!("serviceWorker" in navigator)) return
  const onMessage = (e: MessageEvent<{ type?: string; url?: string } | null>) => {
    if (e.data?.type === "open" && e.data.url?.startsWith("/")) open(e.data.url)
  }
  navigator.serviceWorker.addEventListener("message", onMessage)
  return () => navigator.serviceWorker.removeEventListener("message", onMessage)
}
