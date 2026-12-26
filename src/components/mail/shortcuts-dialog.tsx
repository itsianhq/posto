import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { SHORTCUT_GROUPS } from "@/hooks/use-shortcuts"

const OPERATORS: Array<{ example: string; label: string; sharedOnly?: boolean }> = [
  { example: "from:ana", label: "Sent by someone (name or address)" },
  { example: "to:billing@acme.com", label: "Sent to someone" },
  { example: "subject:invoice", label: "Words in the subject" },
  { example: 'label:"Follow up"', label: "Has a label" },
  { example: "has:attachment", label: "Has attachments" },
  { example: "is:unread", label: "Unread (also is:read, is:starred)" },
  { example: "in:archive", label: "In a folder (inbox, sent, drafts, trash, spam, anywhere)" },
  { example: "after:2026-01-31", label: "On or after a date (UTC)" },
  { example: "before:2026-02-01", label: "Before a date (UTC)" },
  { example: "assignee:me", label: "Assigned to you, a teammate, or none", sharedOnly: true },
  { example: "is:open", label: "Open, closed, assigned or unassigned", sharedOnly: true },
  { example: "has:note", label: "Has internal notes", sharedOnly: true },
]

export function ShortcutsDialog({
  open,
  onOpenChange,
  shared,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  shared: boolean
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Keyboard shortcuts and search</DialogTitle>
          <DialogDescription>Shortcuts work whenever you aren't typing. Press ? to open this again.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-6 sm:grid-cols-2">
          {SHORTCUT_GROUPS.map((group) => {
            const items = group.items.filter((i) => !i.sharedOnly || shared)
            if (items.length === 0) return null
            return (
              <section key={group.title} className="flex flex-col gap-1.5">
                <h3 className="text-xs font-medium text-muted-foreground">{group.title}</h3>
                <dl className="flex flex-col gap-1">
                  {items.map((item) => (
                    <div key={item.label} className="flex items-center justify-between gap-3 text-xs">
                      <dt>{item.label}</dt>
                      <dd>
                        <KbdGroup>
                          {item.keys.map((k, i) => (
                            <span key={i} className="flex items-center gap-1">
                              {i > 0 && item.keys[0] !== "Shift" && <span className="text-muted-foreground">then</span>}
                              <Kbd>{k}</Kbd>
                            </span>
                          ))}
                        </KbdGroup>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            )
          })}
          <section className="flex flex-col gap-1.5 sm:col-span-2">
            <h3 className="text-xs font-medium text-muted-foreground">Search operators</h3>
            <p className="text-xs text-muted-foreground">
              Combine them with words. Search covers every folder except trash and spam unless you add in:.
            </p>
            <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
              {OPERATORS.filter((o) => !o.sharedOnly || shared).map((o) => (
                <div key={o.example} className="flex flex-col text-xs">
                  <dt className="font-mono">{o.example}</dt>
                  <dd className="text-muted-foreground">{o.label}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
