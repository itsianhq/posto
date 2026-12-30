import { useState } from "react"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { PlusSignIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { PageHeader } from "@/components/admin/page-header"
import { DomainsPanel } from "@/components/setup/domains-panel"
import { listMailboxesAdmin } from "@/server/fns/admin"

export const Route = createFileRoute("/admin/domains")({
  loader: () => listMailboxesAdmin(),
  component: DomainsPage,
})

function DomainsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const [adding, setAdding] = useState(false)
  const [token, setToken] = useState("")

  return (
    <>
      <PageHeader
        title="Domains"
        description="Domains that receive and send mail through Posto."
        action={
          <Button onClick={() => setAdding(true)}>
            <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} data-icon="inline-start" />
            Add domain
          </Button>
        }
      />
      <ul className="flex flex-col divide-y rounded-2xl border">
        {data.domains.map((d) => {
          const catchAll = data.mailboxes.find((m) => m.id === d.catchAllMailboxId)
          const count = data.mailboxes.filter((m) => m.domainId === d.id).length
          return (
            <li key={d.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="text-sm font-medium">{d.name}</span>
                <span className="text-xs text-muted-foreground">
                  {count} mailbox{count === 1 ? "" : "es"}
                  {catchAll ? ` · unknown addresses go to ${catchAll.address}` : " · unknown addresses bounce"}
                </span>
              </div>
              <Badge variant={d.routingStatus === "ready" ? "secondary" : "outline"}>
                Receiving {d.routingStatus === "ready" ? "on" : d.routingStatus}
              </Badge>
              <Badge variant={d.sendingStatus === "ready" ? "secondary" : "outline"}>
                Sending {d.sendingStatus === "ready" ? "on" : d.sendingStatus}
              </Badge>
            </li>
          )
        })}
        {data.domains.length === 0 && <li className="px-4 py-6 text-sm text-muted-foreground">No domains yet.</li>}
      </ul>
      <p className="mt-3 text-xs text-muted-foreground">
        Set a catch-all from a mailbox's Manage dialog. To re-check a domain whose sending is pending, open Add domain.
      </p>

      <Dialog
        open={adding}
        onOpenChange={(next) => {
          setAdding(next)
          if (!next) void router.invalidate()
        }}
      >
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Add a domain</DialogTitle>
            <DialogDescription>
              Pick a domain from your Cloudflare account. One click turns on receiving and sending.
            </DialogDescription>
          </DialogHeader>
          <DomainsPanel token={token} setToken={setToken} />
        </DialogContent>
      </Dialog>
    </>
  )
}
