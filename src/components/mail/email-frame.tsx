import { useCallback, useEffect, useRef, useState } from "react"
import { cn } from "cn"
import { useTheme } from "@/lib/theme"

const BASE_CSS = `
  html,body{margin:0;padding:0;background:#fff;color:#1a1a1a;height:auto}
  body{font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;overflow-wrap:anywhere;padding:2px}
  img{max-width:100%;height:auto}
  table{max-width:100%}
  pre{white-space:pre-wrap}
  blockquote{margin:0 0 0 .5em;padding-left:.75em;border-left:2px solid #ddd;color:#555}
  a{color:#2563eb}
  @media (max-width:480px){body{font-size:16px}}
`

const DARK_CSS = `
  :root{color-scheme:dark}
  html,body{background:transparent;color:#e8eaf0}
  blockquote{border-left-color:#3f4554;color:#a3a9b8}
  a{color:#7fb0ff}
`

/** A white email inside the dark theme reads as a card, so keep its text off the edges. */
const CARD_CSS = `body{padding:12px}`

/**
 * Emails that pick their own colors expect a white page, and recoloring them makes text
 * vanish. Only mail without any color of its own follows the app's dark theme.
 */
const hasOwnColors = (html: string) => /bgcolor|background|color\s*[:=]/i.test(html)

function buildDoc(html: string, allowRemote: boolean, themeCss: string) {
  const img = allowRemote ? "'self' data: https: http:" : "'self' data:"
  const csp = `default-src 'none'; img-src ${img}; style-src 'unsafe-inline'; font-src data: ${allowRemote ? "https:" : ""}; media-src 'none'; script-src 'none'; form-action 'none'`
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${csp}"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank"><style>${BASE_CSS}${themeCss}</style></head><body>${html}</body></html>`
}

/** Below this the text is unreadable, so wider emails scroll sideways instead. */
const MIN_ZOOM = 0.4

/** Shrinks an email that is wider than the frame (fixed-width newsletters) until it fits. */
function fitWidth(root: HTMLElement, body: HTMLElement) {
  body.style.removeProperty("zoom")
  const available = root.clientWidth
  if (available === 0) return
  // Percentage widths grow as the zoom shrinks, so one pass isn't always enough.
  let zoom = 1
  for (let i = 0; i < 3 && root.scrollWidth > available + 1 && zoom > MIN_ZOOM; i++) {
    zoom = Math.max(MIN_ZOOM, zoom * (available / root.scrollWidth))
    body.style.setProperty("zoom", String(zoom), "important")
  }
}

/**
 * Renders sanitized email HTML in an iframe that can't run scripts. It keeps
 * same-origin so the parent can size it and cid: images load with the session cookie.
 */
export function EmailFrame({ html, allowRemote, title }: { html: string; allowRemote: boolean; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null)
  const observer = useRef<ResizeObserver | null>(null)
  const [height, setHeight] = useState(0)
  const darkTheme = useTheme().resolved === "dark"
  const dark = darkTheme && !hasOwnColors(html)
  const themeCss = dark ? DARK_CSS : darkTheme ? CARD_CSS : ""

  const attach = useCallback(() => {
    const doc = ref.current?.contentDocument
    if (!doc?.body || !doc.defaultView) return
    const root = doc.documentElement
    // Emails often set height:100% on html/body, which would tie the content's height to
    // the frame's own and keep it collapsed. Inline !important beats anything they ship.
    for (const el of [root, doc.body]) {
      el.style.setProperty("height", "auto", "important")
      el.style.setProperty("min-height", "0", "important")
      el.style.setProperty("max-height", "none", "important")
    }
    // Measure <html>'s box: it includes body margins and floats, and unlike scrollHeight
    // it can get smaller than the frame.
    const measure = () => {
      fitWidth(root, doc.body)
      setHeight(Math.max(24, Math.ceil(root.getBoundingClientRect().height)))
    }
    measure()
    observer.current?.disconnect()
    // Fitting changes the size being observed, so wait a frame rather than loop inside the callback.
    let frame = 0
    // The frame's own observer runs with the frame's layout. This page's observer would run
    // before it and log "ResizeObserver loop" whenever an email opens.
    observer.current = new doc.defaultView.ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(measure)
    })
    observer.current.observe(root)
  }, [])

  useEffect(() => {
    // A srcdoc frame can finish loading before React attaches onLoad, e.g. during hydration.
    if (ref.current?.contentDocument?.readyState === "complete") attach()
    return () => observer.current?.disconnect()
  }, [html, allowRemote, themeCss, attach])

  return (
    <iframe
      ref={ref}
      title={title}
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={buildDoc(html, allowRemote, themeCss)}
      onLoad={attach}
      // Matching color schemes let the frame be see-through instead of white.
      style={{ height, colorScheme: dark ? "dark" : "light" }}
      className={cn("block w-full", !dark && "bg-white", darkTheme && !dark && "rounded-xl")}
    />
  )
}
