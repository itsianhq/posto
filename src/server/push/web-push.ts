import { base64url, fromBase64url } from "@/server/crypto"

const encoder = new TextEncoder()
const CURVE = { name: "ECDH", namedCurve: "P-256" } as const

export type PushTarget = { endpoint: string; p256dh: string; auth: string }
/** Identifies this deployment to push services (RFC 8292). `subject` is a contact URL. */
export type VapidKeys = { publicKey: string; privateKey: JsonWebKey; subject: string }

function concat(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

async function hkdf(salt: Uint8Array<ArrayBuffer>, ikm: Uint8Array<ArrayBuffer>, info: Uint8Array<ArrayBuffer>, length: number) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8))
}

const rawPublicKey = async (key: CryptoKey) => new Uint8Array((await crypto.subtle.exportKey("raw", key)))

/** Encrypts a payload so only the subscribed browser can read it (RFC 8291, aes128gcm). */
export async function encryptPayload(
  payload: string,
  target: Pick<PushTarget, "p256dh" | "auth">,
  // Fixed only in tests, to check against the RFC's example.
  fixed?: { salt: Uint8Array<ArrayBuffer>; keys: CryptoKeyPair },
): Promise<Uint8Array<ArrayBuffer>> {
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16))
  const keys = fixed?.keys ?? ((await crypto.subtle.generateKey(CURVE, true, ["deriveBits"])))
  const browserPublic = fromBase64url(target.p256dh)
  const ourPublic = await rawPublicKey(keys.publicKey)

  const peer = await crypto.subtle.importKey("raw", browserPublic, CURVE, false, [])
  // workers-types names this field `$public`, but the runtime takes the standard `public`.
  const algorithm = { name: "ECDH", public: peer } as unknown as Parameters<SubtleCrypto["deriveBits"]>[0]
  const shared = new Uint8Array(await crypto.subtle.deriveBits(algorithm, keys.privateKey, 256))

  const info = concat(encoder.encode("WebPush: info\0"), browserPublic, ourPublic)
  const ikm = await hkdf(fromBase64url(target.auth), shared, info, 32)
  const cek = await hkdf(salt, ikm, encoder.encode("Content-Encoding: aes128gcm\0"), 16)
  const nonce = await hkdf(salt, ikm, encoder.encode("Content-Encoding: nonce\0"), 12)

  const aes = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"])
  // 0x02 marks the last (here, only) record.
  const plain = concat(encoder.encode(payload), new Uint8Array([2]))
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, plain))

  const recordSize = new Uint8Array(4)
  new DataView(recordSize.buffer).setUint32(0, 4096)
  return concat(salt, recordSize, new Uint8Array([ourPublic.length]), ourPublic, sealed)
}

export async function generateVapidKeys(subject: string): Promise<VapidKeys> {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]))
  return {
    publicKey: base64url(await rawPublicKey(pair.publicKey)),
    privateKey: (await crypto.subtle.exportKey("jwk", pair.privateKey)),
    subject,
  }
}

export async function vapidHeader(endpoint: string, vapid: VapidKeys, now = Date.now()): Promise<string> {
  const part = (value: object) => base64url(encoder.encode(JSON.stringify(value)))
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: vapid.subject }
  const unsigned = `${part({ typ: "JWT", alg: "ES256" })}.${part(claims)}`
  const key = await crypto.subtle.importKey("jwk", vapid.privateKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"])
  const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(unsigned))
  return `vapid t=${unsigned}.${base64url(new Uint8Array(sig))}, k=${vapid.publicKey}`
}

export async function sendWebPush(target: PushTarget, payload: string, vapid: VapidKeys): Promise<Response> {
  return fetch(target.endpoint, {
    method: "POST",
    headers: {
      authorization: await vapidHeader(target.endpoint, vapid),
      "content-encoding": "aes128gcm",
      "content-type": "application/octet-stream",
      ttl: "86400",
      urgency: "high",
    },
    body: await encryptPayload(payload, target),
    signal: AbortSignal.timeout(10_000),
  })
}

const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "push.apple.com",
  "push.services.mozilla.com",
  "notify.windows.com",
]

/** Endpoints come from the browser, so only accept the push services browsers really use. */
export function isPushEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false
  const { protocol, hostname, port } = new URL(value)
  return protocol === "https:" && port === "" && PUSH_HOSTS.some((h) => hostname === h || hostname.endsWith(`.${h}`))
}
