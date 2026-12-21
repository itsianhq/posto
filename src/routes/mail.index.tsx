import { createFileRoute, redirect } from "@tanstack/react-router"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { getSidebar } from "@/server/fns/mail"

export const Route = createFileRoute("/mail/")({
  loader: async () => {
    const { mailboxes } = await getSidebar()
    const first = mailboxes[0]
    if (first) {
      throw redirect({ to: "/mail/$mailboxId/$view", params: { mailboxId: first.id, view: "inbox" } })
    }
  },
  component: NoMailboxes,
})

function NoMailboxes() {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>No mailboxes yet</EmptyTitle>
        <EmptyDescription>Ask an admin to give you access to a mailbox.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
