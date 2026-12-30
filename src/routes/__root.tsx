import { useEffect } from "react"
import { HeadContent, Link, Scripts, createRootRoute, useRouter } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/toast"
import { listenForNotificationClicks } from "@/lib/push"
import { THEME_COLOR, THEME_SCRIPT, watchTheme } from "@/lib/theme"
import { watchViewport } from "@/lib/viewport"
import { getBootState } from "@/server/fns/setup"

import appCss from "../styles.css?url"

export const Route = createRootRoute({
  beforeLoad: async () => ({ boot: await getBootState() }),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" },
      { title: "Posto" },
      // The name iOS suggests under the Home Screen icon.
      { name: "apple-mobile-web-app-title", content: "Posto" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico", sizes: "32x32" },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.json" },
    ],
  }),
  notFoundComponent: () => (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-2 p-6">
      <h1 className="text-lg font-medium">Page not found</h1>
      <p className="text-sm text-muted-foreground">
        The page you're looking for doesn't exist.
      </p>
      <Button className="mt-2 self-start" render={<Link to="/" />}>
        Go to mail
      </Button>
    </main>
  ),
  shellComponent: RootDocument,
})

function RootDocument({ children }: { children: React.ReactNode }) {
  const router = useRouter()
  useEffect(watchTheme, [])
  useEffect(watchViewport, [])
  useEffect(() => listenForNotificationClicks((url) => void router.navigate({ to: url })), [router])

  return (
    // The script below sets the theme before first paint, so <html> differs from the server's.
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta name="theme-color" content={THEME_COLOR.light} suppressHydrationWarning />
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="bg-background text-foreground antialiased">
        <Toaster>{children}</Toaster>
        <Scripts />
      </body>
    </html>
  )
}
