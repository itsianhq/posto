import { Link } from "@tanstack/react-router"
import { Menu01Icon, PencilEdit02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { useSidebar } from "@/components/ui/sidebar"
import type { MailboxInfo } from "@/components/mail/mail-context"
import { VIEW_META } from "@/components/mail/views"
import type { View } from "@/lib/mail-views"

const TAB =
  "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-[0.6875rem] font-medium text-muted-foreground outline-none select-none active:opacity-60 focus-visible:text-foreground"
const SHORT_LABEL: Partial<Record<View, string>> = { assigned: "Mine" }

/** Bottom tabs on phones. Folders without a tab, labels and the account live under More. */
export function MobileTabBar({ mailbox, view, searching }: { mailbox: MailboxInfo; view: View; searching: boolean }) {
  const { setOpenMobile } = useSidebar()
  const tabs: View[] = ["inbox", mailbox.type === "shared" ? "assigned" : "starred", "drafts", "sent"]
  const counts: Partial<Record<View, number>> = {
    inbox: mailbox.unread,
    assigned: mailbox.assigned,
    drafts: mailbox.drafts,
  }
  const elsewhere = searching || !tabs.includes(view)
  return (
    <nav aria-label="Folders" className="shrink-0 border-t bg-background pb-safe md:hidden">
      <div className="flex h-14 px-1">
        {tabs.map((v) => {
          const { icon: Icon, label } = VIEW_META[v]
          const active = v === view && !searching
          const count = counts[v] ?? 0
          return (
            <Link
              key={v}
              to="/mail/$mailboxId/$view"
              params={{ mailboxId: mailbox.id, view: v }}
              aria-current={active ? "page" : undefined}
              className={cn(TAB, active && "text-primary")}
            >
              <span className="relative">
                <HugeiconsIcon icon={Icon} strokeWidth={2} className={cn("size-6", active && "fill-primary/20")} />
                {count > 0 && (
                  <span className="absolute -top-1 left-3.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[0.625rem] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background">
                    {count > 99 ? "99+" : count}
                  </span>
                )}
              </span>
              {SHORT_LABEL[v] ?? label}
            </Link>
          )
        })}
        <button type="button" className={cn(TAB, elsewhere && "text-primary")} onClick={() => setOpenMobile(true)}>
          <HugeiconsIcon icon={Menu01Icon} strokeWidth={elsewhere ? 2.5 : 2} className="size-6" />
          More
        </button>
      </div>
    </nav>
  )
}

export function ComposeButton({ className }: { className?: string }) {
  return (
    <Button
      size="lg"
      className={cn("h-14 rounded-2xl px-5 shadow-lg md:hidden [&_svg]:size-5", className)}
      render={<Link to="." search={(prev: Record<string, unknown>) => ({ ...prev, compose: "new" })} />}
    >
      <HugeiconsIcon icon={PencilEdit02Icon} strokeWidth={2} data-icon="inline-start" />
      Compose
    </Button>
  )
}
