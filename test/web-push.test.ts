import { describe, expect, it } from "vitest"
import { base64url, fromBase64url } from "@/server/crypto"
import { encryptPayload, generateVapidKeys, isPushEndpoint, vapidHeader } from "@/server/push/web-push"

describe("encryptPayload", () => {
  it("matches the example in RFC 8291, appendix A", async () => {
    const publicKey = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"
    const raw = fromBase64url(publicKey)
    const jwk = {
      kty: "EC",
      crv: "P-256",
      x: base64url(raw.slice(1, 33)),
      y: base64url(raw.slice(33)),
    }
    const curve = { name: "ECDH", namedCurve: "P-256" }
    const keys = {
      publicKey: await crypto.subtle.importKey("jwk", jwk, curve, true, []),
      privateKey: await crypto.subtle.importKey(
        "jwk",
        { ...jwk, d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" },
        curve,
        true,
        ["deriveBits"],
      ),
    }
    const body = await encryptPayload(
      "When I grow up, I want to be a watermelon",
      {
        p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
        auth: "BTBZMqHH6r4Tts7J_aSIgg",
      },
      { salt: fromBase64url("DGv6ra1nlYgDCS1FRnbzlw"), keys },
    )
    expect(base64url(body)).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    )
  })
})

describe("vapidHeader", () => {
  it("signs a token for the push service's origin", async () => {
    const vapid = await generateVapidKeys("https://mail.example.com")
    const header = await vapidHeader("https://web.push.apple.com/abc", vapid, 0)
    const [, head, claims, sig, key] = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header)!
    expect(JSON.parse(new TextDecoder().decode(fromBase64url(claims)))).toEqual({
      aud: "https://web.push.apple.com",
      exp: 43200,
      sub: "https://mail.example.com",
    })
    const algorithm = { name: "ECDSA", namedCurve: "P-256" }
    const publicKey = await crypto.subtle.importKey("raw", fromBase64url(key), algorithm, false, ["verify"])
    const signed = new TextEncoder().encode(`${head}.${claims}`)
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, publicKey, fromBase64url(sig), signed)).toBe(true)
  })
})

describe("isPushEndpoint", () => {
  it("accepts only known push services over https", () => {
    expect(isPushEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true)
    expect(isPushEndpoint("https://web.push.apple.com/abc")).toBe(true)
    expect(isPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true)
    expect(isPushEndpoint("http://fcm.googleapis.com/abc")).toBe(false)
    expect(isPushEndpoint("https://evilpush.apple.com/abc")).toBe(false)
    expect(isPushEndpoint("https://example.com/web.push.apple.com")).toBe(false)
    expect(isPushEndpoint("nope")).toBe(false)
  })
})
