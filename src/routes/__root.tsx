import { HeadContent, Link, Scripts, createRootRoute } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { Toaster } from "@/components/ui/toast"
import { getBootState } from "@/server/fns/setup"

import appCss from "../styles.css?url"

export const Route = createRootRoute({
  beforeLoad: async () => ({ boot: await getBootState() }),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Posto" },
    ],
    links: [{ rel: "stylesheet", href: appCss }],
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
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body className="bg-background text-foreground antialiased">
        <Toaster>{children}</Toaster>
        <Scripts />
      </body>
    </html>
  )
}
