import type { Header } from "postal-mime"

export type AuthVerdicts = {
  spf: string | null
  dkim: string | null
  dmarc: string | null
}

const TRUSTED_AUTHSERV = "mx.cloudflare.net"

/**
 * Only the topmost Authentication-Results added by Cloudflare counts: senders can
 * put forged ones further down the header block.
 */
export function readAuthResults(headers: Header[]): AuthVerdicts {
  const header = headers.find((h) => h.key === "authentication-results")
  const empty = { spf: null, dkim: null, dmarc: null }
  if (!header) return empty

  const [authserv, ...results] = header.value.split(";")
  if (authserv?.trim().toLowerCase() !== TRUSTED_AUTHSERV) return empty

  const pick = (method: string) => {
    const found = results
      .map((r) => r.trim().toLowerCase())
      .filter((r) => r.startsWith(`${method}=`))
      .map((r) => r.slice(method.length + 1).split(/\s/)[0]!)
    if (found.length === 0) return null
    return found.includes("pass") ? "pass" : found[0]!
  }

  return { spf: pick("spf"), dkim: pick("dkim"), dmarc: pick("dmarc") }
}
