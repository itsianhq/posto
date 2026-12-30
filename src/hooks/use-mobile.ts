import { useSyncExternalStore } from "react"

const QUERY = "(max-width: 767px)"

function subscribe(notify: () => void) {
  const media = window.matchMedia(QUERY)
  media.addEventListener("change", notify)
  return () => media.removeEventListener("change", notify)
}

/** Reads the current layout outside render, e.g. in an effect that runs before hydration settles. */
export function isMobileNow() {
  return window.matchMedia(QUERY).matches
}

/** True below Tailwind's `md`, where Posto switches to its phone layout. */
export function useIsMobile() {
  return useSyncExternalStore(subscribe, isMobileNow, () => false)
}
