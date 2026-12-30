import { useSyncExternalStore } from "react"

export const THEMES = ["light", "dark", "system"] as const
export type Theme = (typeof THEMES)[number]

const KEY = "posto-theme"
const DARK_QUERY = "(prefers-color-scheme: dark)"

/** Browser and status bar color. Matches --background in styles.css. */
export const THEME_COLOR = { light: "#ffffff", dark: "#0d0f15" } as const

/** Runs inline in <head>, before anything paints, so dark mode never flashes white. */
export const THEME_SCRIPT = `(function(){var t;try{t=localStorage.getItem("${KEY}")}catch(e){}
if(t==="dark"||(t!=="light"&&matchMedia("${DARK_QUERY}").matches)){document.documentElement.classList.add("dark");document.querySelector('meta[name="theme-color"]').content="${THEME_COLOR.dark}"}})()`

const listeners = new Set<() => void>()
let current: Theme | null = null

function readTheme(): Theme {
  if (current) return current
  let stored: string | null = null
  try {
    stored = localStorage.getItem(KEY)
  } catch {
    // storage blocked: follow the device
  }
  return (current = stored === "light" || stored === "dark" ? stored : "system")
}

function resolve(): "light" | "dark" {
  const theme = readTheme()
  if (theme !== "system") return theme
  return matchMedia(DARK_QUERY).matches ? "dark" : "light"
}

function apply() {
  const resolved = resolve()
  document.documentElement.classList.toggle("dark", resolved === "dark")
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[resolved])
  for (const notify of listeners) notify()
}

export function setTheme(theme: Theme) {
  current = theme
  try {
    if (theme === "system") localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, theme)
  } catch {
    // storage blocked: the choice lasts until the page closes
  }
  apply()
}

/** Follows the device's setting and changes made in other tabs. */
export function watchTheme() {
  const media = matchMedia(DARK_QUERY)
  const onStorage = (e: StorageEvent) => {
    if (e.key !== KEY && e.key !== null) return
    current = null
    apply()
  }
  media.addEventListener("change", apply)
  window.addEventListener("storage", onStorage)
  return () => {
    media.removeEventListener("change", apply)
    window.removeEventListener("storage", onStorage)
  }
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => listeners.delete(notify)
}

/** The server can't know the theme, so the first render is always light / system. */
export function useTheme() {
  const theme = useSyncExternalStore<Theme>(subscribe, readTheme, () => "system")
  const resolved = useSyncExternalStore<"light" | "dark">(subscribe, resolve, () => "light")
  return { theme, resolved }
}
