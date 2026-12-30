import { useState } from "react"
import { createFileRoute } from "@tanstack/react-router"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { PageHeader } from "@/components/admin/page-header"
import { formatFullDate } from "@/lib/format"
import { listAudit } from "@/server/fns/admin"

export const Route = createFileRoute("/admin/audit")({
  loader: () => listAudit({ data: {} }),
  component: AuditPage,
})

type Entry = Awaited<ReturnType<typeof listAudit>>[number]

const LABELS: Record<string, string> = {
  "invite.create": "Invited",
  "invite.revoke": "Revoked invite for",
  "invite.accept": "Accepted invite",
  "user.disable": "Disabled",
  "user.enable": "Enabled",
  "user.role": "Changed role of",
  "user.password_reset": "Set a new password for",
  "mailbox.create": "Created mailbox",
  "mailbox.update": "Updated mailbox",
  "mailbox.delete": "Deleted mailbox",
  "mailbox.member_set": "Changed members of",
  "mailbox.member_remove": "Removed a member from",
  "alias.create": "Added alias to",
  "alias.remove": "Removed alias",
  "domain.catch_all": "Changed catch-all for",
}

function AuditPage() {
  const first = Route.useLoaderData()
  const [entries, setEntries] = useState<Entry[]>(first)
  const [more, setMore] = useState(first.length === 100)
  const [loading, setLoading] = useState(false)

  return (
    <>
      <PageHeader title="Audit log" description="Admin actions, newest first." />
      <ul className="divide-y rounded-2xl border md:hidden">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-col gap-0.5 px-4 py-3">
            <span className="text-[0.9375rem] [overflow-wrap:anywhere]">
              {LABELS[e.action] ?? e.action} <span className="text-muted-foreground">{e.target}</span>
            </span>
            <span className="text-sm text-muted-foreground" suppressHydrationWarning>
              {e.userName ?? "Deleted user"} · {formatFullDate(e.at)}
            </span>
          </li>
        ))}
        {entries.length === 0 && <li className="px-4 py-6 text-sm text-muted-foreground">Nothing logged yet.</li>}
      </ul>
      <div className="rounded-2xl border px-2 max-md:hidden">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>When</TableHead>
              <TableHead>Who</TableHead>
              <TableHead>What</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((e) => (
              <TableRow key={e.id}>
                <TableCell className="text-xs whitespace-nowrap text-muted-foreground" suppressHydrationWarning>
                  {formatFullDate(e.at)}
                </TableCell>
                <TableCell className="text-sm">{e.userName ?? "Deleted user"}</TableCell>
                <TableCell className="text-sm">
                  {LABELS[e.action] ?? e.action} <span className="text-muted-foreground">{e.target}</span>
                </TableCell>
              </TableRow>
            ))}
            {entries.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} className="text-sm text-muted-foreground">
                  Nothing logged yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      {more && (
        <div className="mt-3 flex justify-center">
          <Button
            variant="ghost"
            size="sm"
            disabled={loading}
            onClick={async () => {
              setLoading(true)
              const next = await listAudit({ data: { before: entries[entries.length - 1]!.at } })
              setEntries((list) => [...list, ...next])
              setMore(next.length === 100)
              setLoading(false)
            }}
          >
            {loading && <Spinner data-icon="inline-start" />}
            Load older
          </Button>
        </div>
      )}
    </>
  )
}
