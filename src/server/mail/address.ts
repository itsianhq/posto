import type { Address } from "postal-mime"

export type EmailAddress = { name: string; address: string }

export function splitAddress(raw: string): { local: string; domain: string } | null {
  const at = raw.lastIndexOf("@")
  if (at <= 0 || at === raw.length - 1) return null
  return {
    local: raw.slice(0, at).toLowerCase(),
    domain: raw.slice(at + 1).toLowerCase(),
  }
}

/** Lowercases and drops a `+tag`, so `Ana+news@x.com` routes like `ana@x.com`. */
export function routingLocalPart(local: string) {
  const plus = local.indexOf("+")
  return (plus > 0 ? local.slice(0, plus) : local).toLowerCase()
}

export function flattenAddresses(list: Address[] | Address | undefined): EmailAddress[] {
  if (!list) return []
  const items = Array.isArray(list) ? list : [list]
  const out: EmailAddress[] = []
  for (const item of items) {
    if (item.group) {
      for (const m of item.group) out.push({ name: m.name ?? "", address: m.address.toLowerCase() })
    } else if (item.address) {
      out.push({ name: item.name ?? "", address: item.address.toLowerCase() })
    }
  }
  return out
}

export function formatAddress(a: EmailAddress) {
  return a.name ? `${a.name} <${a.address}>` : a.address
}
