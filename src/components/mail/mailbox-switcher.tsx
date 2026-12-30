import { useEffect } from "react"
import { useNavigate } from "@tanstack/react-router"
import { Tick02Icon, UnfoldMoreIcon, UserGroupIcon, UserIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar"
import type { getSidebar } from "@/server/fns/mail"

type Mailbox = Awaited<ReturnType<typeof getSidebar>>["mailboxes"][number]

function MailboxMark({ mailbox, className }: { mailbox: Mailbox; className?: string }) {
  const Icon = mailbox.type === "shared" ? UserGroupIcon : UserIcon
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md",
        mailbox.type === "shared" ? "bg-primary text-primary-foreground" : "bg-muted text-foreground",
        className,
      )}
    >
      <HugeiconsIcon icon={Icon} strokeWidth={2} className="size-4" />
    </span>
  )
}

function isMac() {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform)
}

export function MailboxSwitcher({
  teamName,
  mailboxes,
  current,
}: {
  teamName: string
  mailboxes: Mailbox[]
  current: Mailbox
}) {
  const navigate = useNavigate()
  const otherUnread = mailboxes.some((m) => m.id !== current.id && m.unread > 0)
  const personal = mailboxes.filter((m) => m.type === "personal")
  const shared = mailboxes.filter((m) => m.type === "shared")
  const ordered = [...personal, ...shared]

  function open(m: Mailbox) {
    void navigate({ to: "/mail/$mailboxId/$view", params: { mailboxId: m.id, view: "inbox" } })
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      const n = Number(e.key)
      if (!Number.isInteger(n) || n < 1 || n > 9) return
      const target = ordered[n - 1]
      if (!target) return
      e.preventDefault()
      open(target)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  })

  const mod = isMac() ? "⌘" : "Ctrl+"

  const item = (m: Mailbox) => {
    const index = ordered.indexOf(m)
    return (
      <DropdownMenuItem key={m.id} onClick={() => open(m)} className="gap-2 py-1.5">
        <MailboxMark mailbox={m} className="size-6" />
        <span className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="truncate">{m.type === "shared" ? m.displayName : m.address}</span>
          {m.type === "shared" && <span className="truncate text-[0.625rem] text-muted-foreground">{m.address}</span>}
        </span>
        {m.id === current.id ? (
          <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} className="text-muted-foreground" />
        ) : m.unread > 0 ? (
          <span className="rounded-full bg-primary px-1.5 text-[0.625rem] leading-4 font-medium text-primary-foreground tabular-nums">
            {m.unread}
          </span>
        ) : null}
        {index < 9 && <DropdownMenuShortcut>{`${mod}${index + 1}`}</DropdownMenuShortcut>}
      </DropdownMenuItem>
    )
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<SidebarMenuButton size="lg" aria-label={`Switch mailbox, current ${current.address}`} />}
          >
            <span className="relative">
              <MailboxMark mailbox={current} />
              {otherUnread && (
                <span
                  className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-sidebar bg-primary"
                  aria-label="Other mailboxes have unread mail"
                />
              )}
            </span>
            <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
              <span className="truncate text-sm font-medium">
                {current.type === "shared" ? current.displayName : teamName}
              </span>
              <span className="truncate text-xs text-muted-foreground">{current.address}</span>
            </span>
            <HugeiconsIcon icon={UnfoldMoreIcon} strokeWidth={2} className="text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-72" side="bottom">
            <div className="px-2 py-1.5 text-xs text-muted-foreground">{teamName}</div>
            {personal.length > 0 && (
              <DropdownMenuGroup>
                <DropdownMenuLabel className="text-[0.625rem] tracking-wide text-muted-foreground uppercase">
                  Personal
                </DropdownMenuLabel>
                {personal.map(item)}
              </DropdownMenuGroup>
            )}
            {shared.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel className="text-[0.625rem] tracking-wide text-muted-foreground uppercase">
                    Shared inboxes
                  </DropdownMenuLabel>
                  {shared.map(item)}
                </DropdownMenuGroup>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
