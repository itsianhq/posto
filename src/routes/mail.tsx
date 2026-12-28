import { useState } from "react"
import { Outlet, createFileRoute, redirect, useNavigate, useParams, useRouter } from "@tanstack/react-router"
import { ConfirmProvider } from "@/components/confirm"
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar"
import { toast } from "@/components/ui/toast"
import { AppSidebar } from "@/components/mail/app-sidebar"
import { HelpProvider } from "@/components/mail/mail-context"
import { ShortcutsDialog } from "@/components/mail/shortcuts-dialog"
import { useRealtime } from "@/hooks/use-realtime"
import { useShortcuts } from "@/hooks/use-shortcuts"
import type { View } from "@/lib/mail-views"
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
  const navigate = useNavigate()
  const params = useParams({ strict: false })
  const [helpOpen, setHelpOpen] = useState(false)
  const current = sidebar.mailboxes.find((m) => m.id === params.mailboxId) ?? sidebar.mailboxes.at(0)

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
    if (event.type === "thread.assigned") {
      const mailbox = sidebar.mailboxes.find((m) => m.id === event.mailboxId)
      const what = event.count > 1 ? `${event.count} conversations` : `“${event.subject || "(no subject)"}”`
      toast(`${event.by} assigned you ${what}`, { description: mailbox?.displayName })
      if (typeof Notification !== "undefined" && Notification.permission === "granted" && document.hidden) {
        new Notification(`${event.by} assigned you ${what}`, { tag: `assign:${event.threadIds[0]}` })
      }
    }
  })

  const go = (view: View) => () => {
    if (!current) return false
    if (view === "assigned" && current.type !== "shared") return false
    void navigate({ to: "/mail/$mailboxId/$view", params: { mailboxId: current.id, view } })
  }

  useShortcuts({
    "?": () => setHelpOpen(true),
    c: () => {
      if (!current) return false
      void navigate({
        to: "/mail/$mailboxId/$view",
        params: { mailboxId: current.id, view: params.view ?? "inbox" },
        search: (prev: Record<string, unknown>) => ({ ...prev, compose: "new" }),
      })
    },
    "g i": go("inbox"),
    "g s": go("starred"),
    "g m": go("assigned"),
    "g d": go("drafts"),
    "g t": go("sent"),
    "g e": go("archive"),
  })

  return (
    <HelpProvider value={() => setHelpOpen(true)}>
      <ConfirmProvider>
        <SidebarProvider>
          <AppSidebar teamName={boot.teamName ?? "Posto"} data={sidebar} />
          <SidebarInset className="h-svh min-w-0 overflow-hidden">
            <Outlet />
          </SidebarInset>
        </SidebarProvider>
      </ConfirmProvider>
      <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} shared={current?.type === "shared"} />
    </HelpProvider>
  )
}
