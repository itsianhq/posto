import { createFileRoute, redirect, useRouter } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { authClient } from "@/lib/auth-client"

export const Route = createFileRoute("/")({
  beforeLoad: ({ context }) => {
    if (!context.boot.setupCompleted) throw redirect({ to: "/setup" })
    if (!context.boot.user) throw redirect({ to: "/login" })
  },
  component: Home,
})

function Home() {
  const { boot } = Route.useRouteContext()
  const router = useRouter()
  return (
    <main className="mx-auto flex min-h-svh max-w-md flex-col justify-center gap-4 p-6">
      <div>
        <h1 className="text-lg font-medium">{boot.teamName ?? "Posto"}</h1>
        <p className="text-sm text-muted-foreground">
          Signed in as {boot.user?.email}. The inbox is coming next.
        </p>
      </div>
      <Button
        variant="outline"
        className="self-start"
        onClick={async () => {
          await authClient.signOut()
          await router.invalidate()
        }}
      >
        Sign out
      </Button>
    </main>
  )
}
