import { Link, Outlet, createFileRoute, redirect } from "@tanstack/react-router"
import { PageBar } from "@/components/page-bar"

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
      <PageBar title="Admin" subtitle={boot.teamName ?? "Posto"} width="max-w-5xl">
        <nav
          aria-label="Admin sections"
          className="no-scrollbar flex gap-1 overflow-x-auto max-md:w-full max-md:px-2 max-md:pb-2"
        >
          {NAV.map((n) => (
            <Link
              key={n.to}
              to={n.to}
              className="shrink-0 rounded-xl px-2.5 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground max-md:rounded-full max-md:px-3.5 max-md:py-2"
              activeProps={{ className: "bg-muted font-medium text-foreground" }}
            >
              {n.label}
            </Link>
          ))}
        </nav>
      </PageBar>
      <main className="mx-auto max-w-5xl px-4 py-6 max-md:pt-5 max-md:pb-[calc(env(safe-area-inset-bottom)+2rem)]">
        <Outlet />
      </main>
    </div>
  )
}
