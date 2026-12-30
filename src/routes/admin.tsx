import { Link, Outlet, createFileRoute, redirect } from "@tanstack/react-router"
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Button } from "@/components/ui/button"

const NAV = [
  { to: "/admin/users", label: "Users" },
  { to: "/admin/mailboxes", label: "Mailboxes" },
  { to: "/admin/domains", label: "Domains" },
  { to: "/admin/audit", label: "Audit log" },
] as const

export const Route = createFileRoute("/admin")({
  beforeLoad: ({ context }) => {
    if (!context.boot.setupCompleted) throw redirect({ to: "/setup" })
    if (!context.boot.user) throw redirect({ to: "/login" })
    if (context.boot.user.role !== "admin") throw redirect({ to: "/mail" })
  },
  component: AdminLayout,
})

function AdminLayout() {
  const { boot } = Route.useRouteContext()
  return (
    <div className="min-h-svh bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Button variant="ghost" size="sm" render={<Link to="/mail" />}>
            <HugeiconsIcon icon={ArrowLeft02Icon} strokeWidth={2} data-icon="inline-start" />
            Mail
          </Button>
          <div className="flex flex-col leading-tight">
            <span className="text-sm font-semibold">Admin</span>
            <span className="text-xs text-muted-foreground">{boot.teamName ?? "Posto"}</span>
          </div>
          <nav aria-label="Admin sections" className="flex flex-wrap gap-1">
            {NAV.map((n) => (
              <Link
                key={n.to}
                to={n.to}
                className="rounded-md px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                activeProps={{ className: "bg-muted font-medium text-foreground" }}
              >
                {n.label}
              </Link>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">
        <Outlet />
      </main>
    </div>
  )
}
