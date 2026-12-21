import { Outlet, createFileRoute, redirect, useRouter } from "@tanstack/react-router"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { toast } from "@/components/ui/toast"
import { AppSidebar } from "@/components/mail/app-sidebar"
import { useRealtime } from "@/hooks/use-realtime"
import { getSidebar } from "@/server/fns/mail"

export const Route = createFileRoute("/mail")({
  beforeLoad: ({ context }) => {
    if (!context.boot.setupCompleted) throw redirect({ to: "/setup" })
    if (!context.boot.user) throw redirect({ to: "/login" })
  },
  loader: () => getSidebar(),
  component: MailLayout,
})

function MailLayout() {
  const sidebar = Route.useLoaderData()
  const { boot } = Route.useRouteContext()
  const router = useRouter()

  useRealtime((event) => {
    void router.invalidate()
    if (event.type === "message.new" && !event.spam) {
      const mailbox = sidebar.mailboxes.find((m) => m.id === event.mailboxId)
      toast(event.from, {
        description: `${event.subject || "(no subject)"}${mailbox ? ` · ${mailbox.address}` : ""}`,
      })
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) {
        new Notification(event.from, { body: event.subject || event.snippet, tag: event.threadId })
      }
    }
  })

  return (
    <SidebarProvider>
      <AppSidebar teamName={boot.teamName ?? "Posto"} data={sidebar} />
      <SidebarInset className="h-svh min-w-0 overflow-hidden">
        <Outlet />
      </SidebarInset>
    </SidebarProvider>
  )
}
