/**
 * iOS slides the keyboard over the page instead of resizing it. These variables let
 * full-screen surfaces fit the part that is still visible:
 * --keyboard: height covered by the keyboard, --viewport-top: how far the page was pushed up.
 */
export function watchViewport() {
  const viewport = window.visualViewport
  if (!viewport) return
  const root = document.documentElement
  const update = () => {
    // Pinch zoom also shrinks the visual viewport, and nothing should move for that.
    const zoomed = viewport.scale > 1.01
    const covered = zoomed ? 0 : Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
    root.style.setProperty("--keyboard", `${Math.round(covered)}px`)
    root.style.setProperty("--viewport-top", `${zoomed ? 0 : Math.round(viewport.offsetTop)}px`)
  }
  update()
  viewport.addEventListener("resize", update)
  viewport.addEventListener("scroll", update)
  return () => {
    viewport.removeEventListener("resize", update)
    viewport.removeEventListener("scroll", update)
  }
}
