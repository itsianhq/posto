const encoder = new TextEncoder()

export function randomToken(bytes = 32): string {
  const buf = crypto.getRandomValues(new Uint8Array(bytes))
  return base64url(buf)
}

export function base64url(buf: Uint8Array): string {
  let s = ""
  for (const b of buf) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function fromBase64url(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"))
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}

async function hmacKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  )
}

export async function sign(secret: string, payload: string): Promise<string> {
  const sig = await crypto.subtle.sign(
    "HMAC",
    await hmacKey(secret),
    encoder.encode(payload),
  )
  return `${payload}.${base64url(new Uint8Array(sig))}`
}

export async function verifySigned(
  secret: string,
  token: string,
): Promise<string | null> {
  const dot = token.lastIndexOf(".")
  if (dot < 0) return null
  const payload = token.slice(0, dot)
  const expected = await sign(secret, payload)
  if (expected.length !== token.length) return null
  let diff = 0
  for (let i = 0; i < token.length; i++)
    diff |= expected.charCodeAt(i) ^ token.charCodeAt(i)
  return diff === 0 ? payload : null
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(input))
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
}
