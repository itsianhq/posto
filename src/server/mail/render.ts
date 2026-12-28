const REMOVE =
  "script, iframe, frame, frameset, object, embed, applet, form, base, link, meta, noscript, template, portal"
const URL_ATTRS = new Set(["href", "src", "xlink:href", "action", "formaction", "poster", "background"])
const DANGEROUS_URL = /^\s*(javascript|vbscript|data:(?!image\/(png|gif|jpe?g|webp);))/i

/** Content-IDs the HTML shows as images (`cid:` URLs), without angle brackets. */
export function referencedCids(html: string | null | undefined) {
  return new Set([...(html ?? "").matchAll(/cid:([^"'\s)>]+)/gi)].map((m) => m[1].replace(/^<|>$/g, "")))
}

/**
 * Server-side pass over untrusted email HTML. The client still renders it in a
 * sandboxed iframe with a CSP, so this is one of two layers, not the only one.
 */
export async function sanitizeEmailHtml(
  html: string,
  cidUrl: (cid: string) => string | null,
): Promise<{ html: string; hasRemoteImages: boolean }> {
  let hasRemoteImages = false

  const rewriter = new HTMLRewriter()
    .on(REMOVE, {
      element(el) {
        el.remove()
      },
    })
    .on("*", {
      element(el) {
        const names: string[] = []
        for (const [name, value] of el.attributes as unknown as Iterable<[string, string]>) {
          const lower = name.toLowerCase()
          if (lower.startsWith("on") || lower === "srcdoc" || lower === "ping") names.push(name)
          else if (URL_ATTRS.has(lower) && DANGEROUS_URL.test(value)) names.push(name)
        }
        for (const name of names) el.removeAttribute(name)
      },
    })
    .on("a[href]", {
      element(el) {
        el.setAttribute("target", "_blank")
        el.setAttribute("rel", "noopener noreferrer nofollow")
      },
    })
    .on("img[src]", {
      element(el) {
        const src = el.getAttribute("src") ?? ""
        if (/^cid:/i.test(src)) {
          const url = cidUrl(src.slice(4).replace(/^<|>$/g, ""))
          if (url) el.setAttribute("src", url)
          else el.removeAttribute("src")
        } else if (/^(https?:)?\/\//i.test(src)) {
          hasRemoteImages = true
        }
      },
    })
    .on("[style]", {
      element(el) {
        if (/url\s*\(\s*['"]?\s*(https?:)?\/\//i.test(el.getAttribute("style") ?? "")) {
          hasRemoteImages = true
        }
      },
    })
    .on("[background]", {
      element() {
        hasRemoteImages = true
      },
    })

  const out = await rewriter
    .transform(new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }))
    .text()
  return { html: out, hasRemoteImages }
}
