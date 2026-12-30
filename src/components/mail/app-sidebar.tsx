import { useEffect, useState } from "react"
import { Link, useLocation, useParams, useRouter, useSearch } from "@tanstack/react-router"
import { Delete02Icon, Logout01Icon, MoreHorizontalIcon, PencilEdit02Icon, PlusSignIcon, Settings01Icon, Shield01Icon, UnfoldMoreIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar"
import { DeleteLabelDialog, LabelDialog, LabelDot } from "@/components/mail/labels"
import { MailboxSwitcher } from "@/components/mail/mailbox-switcher"
import { VIEW_META, VIEW_ORDER } from "@/components/mail/views"
import { authClient } from "@/lib/auth-client"
import { initials } from "@/lib/format"
import type { LabelInfo } from "@/lib/labels"
import { ThemeToggle } from "@/components/theme-toggle"
import type { View } from "@/lib/mail-views"
import { disablePush } from "@/lib/push"
import { searchToken, soleLabel } from "@/lib/search-query"
import type { getSidebar } from "@/server/fns/mail"

type SidebarData = Awaited<ReturnType<typeof getSidebar>>

export function AppSidebar({ teamName, data }: { teamName: string; data: SidebarData }) {
  const params = useParams({ strict: false }) as { mailboxId?: string; view?: View }
  const { q } = useSearch({ strict: false })
  const router = useRouter()
  const current = data.mailboxes.find((m) => m.id === params.mailboxId) ?? data.mailboxes.at(0)
  const activeLabel = soleLabel(q)?.toLowerCase()
  const href = useLocation({ select: (l) => l.href })
  const { setOpenMobile } = useSidebar()
  // On phones the sidebar covers the page, so get out of the way once something was picked.
  useEffect(() => setOpenMobile(false), [href, setOpenMobile])
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<LabelInfo | null>(null)
  const [deleting, setDeleting] = useState<LabelInfo | null>(null)

  return (
    <Sidebar>
      <SidebarHeader className="gap-2">
        {current && <MailboxSwitcher teamName={teamName} mailboxes={data.mailboxes} current={current} />}
        {current && (
          <Button
            className="w-full justify-start max-md:hidden"
            size="lg"
            render={
              <Link
                to="."
                search={(prev: Record<string, unknown>) => ({ ...prev, compose: "new" })}
              />
            }
          >
            <HugeiconsIcon icon={PencilEdit02Icon} strokeWidth={2} data-icon="inline-start" />
            Compose
          </Button>
        )}
      </SidebarHeader>

      <SidebarContent>
        {current && (
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {VIEW_ORDER.filter((v) => !VIEW_META[v].sharedOnly || current.type === "shared").map((v) => {
                  const meta = VIEW_META[v]
                  const count =
                    v === "inbox" ? current.unread : v === "drafts" ? current.drafts : v === "assigned" ? current.assigned : 0
                  return (
                    <SidebarMenuItem key={v}>
                      <SidebarMenuButton
                        isActive={params.view === v && !q}
                        render={<Link to="/mail/$mailboxId/$view" params={{ mailboxId: current.id, view: v }} />}
                      >
                        <HugeiconsIcon icon={meta.icon} strokeWidth={2} />
                        <span>{meta.label}</span>
                      </SidebarMenuButton>
                      {count > 0 && <SidebarMenuBadge>{count}</SidebarMenuBadge>}
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
        {current && (
          <SidebarGroup>
            <SidebarGroupLabel>Labels</SidebarGroupLabel>
            <SidebarGroupAction title="New label" onClick={() => setCreating(true)}>
              <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
              <span className="sr-only">New label</span>
            </SidebarGroupAction>
            <SidebarGroupContent>
              <SidebarMenu>
                {current.labels.map((l) => (
                  <SidebarMenuItem key={l.id}>
                    <SidebarMenuButton
                      isActive={activeLabel === l.name.toLowerCase()}
                      render={
                        <Link
                          to="/mail/$mailboxId/$view"
                          params={{ mailboxId: current.id, view: params.view ?? "inbox" }}
                          search={{ q: searchToken("label", l.name) }}
                        />
                      }
                    >
                      <LabelDot color={l.color} className="mx-0.75" />
                      <span>{l.name}</span>
                    </SidebarMenuButton>
                    <DropdownMenu>
                      <DropdownMenuTrigger render={<SidebarMenuAction showOnHover aria-label={`Options for ${l.name}`} />}>
                        <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={2} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent side="right" align="start" className="w-40">
                        <DropdownMenuItem onClick={() => setEditing(l)}>
                          <HugeiconsIcon icon={PencilEdit02Icon} strokeWidth={2} />
                          Edit
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={() => setDeleting(l)}>
                          <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </SidebarMenuItem>
                ))}
                {current.labels.length === 0 && (
                  <SidebarMenuItem>
                    <SidebarMenuButton className="text-muted-foreground" onClick={() => setCreating(true)}>
                      <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
                      <span>Create a label</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>
      {current && (
        <>
          <LabelDialog open={creating} onOpenChange={setCreating} mailboxId={current.id} />
          <LabelDialog
            open={Boolean(editing)}
            onOpenChange={(o) => !o && setEditing(null)}
            mailboxId={current.id}
            label={editing}
            onSaved={(saved) => {
              // Keep an open label search pointing at the renamed label.
              if (editing && activeLabel === editing.name.toLowerCase() && saved.name !== editing.name) {
                void router.navigate({
                  to: "/mail/$mailboxId/$view",
                  params: { mailboxId: current.id, view: params.view ?? "inbox" },
                  search: { q: searchToken("label", saved.name) },
                })
              }
            }}
          />
          <DeleteLabelDialog label={deleting} onOpenChange={(o) => !o && setDeleting(null)} />
        </>
      )}

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem className="flex items-center gap-1">
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="min-w-0 flex-1" />}>
                <Avatar className="size-7 max-md:size-9">
                  <AvatarFallback>{initials(data.user.name)}</AvatarFallback>
                </Avatar>
                <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
                  <span className="truncate text-xs font-medium max-md:text-base">{data.user.name}</span>
                  <span className="truncate text-xs text-muted-foreground max-md:text-sm">{data.user.email}</span>
                </span>
                <HugeiconsIcon icon={UnfoldMoreIcon} strokeWidth={2} />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" className="w-56">
                <div className="truncate px-2 py-1.5 text-xs text-muted-foreground max-md:px-3 max-md:text-sm">{data.user.email}</div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.navigate({ to: "/settings" })}>
                  <HugeiconsIcon icon={Settings01Icon} strokeWidth={2} />
                  Settings
                </DropdownMenuItem>
                {data.user.role === "admin" && (
                  <DropdownMenuItem onClick={() => router.navigate({ to: "/admin/users" })}>
                    <HugeiconsIcon icon={Shield01Icon} strokeWidth={2} />
                    Admin
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={async () => {
                    // Mail must stop showing up on a device nobody is signed in on.
                    await disablePush().catch(() => {})
                    await authClient.signOut()
                    await router.invalidate()
                    await router.navigate({ to: "/login" })
                  }}
                >
                  <HugeiconsIcon icon={Logout01Icon} strokeWidth={2} />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <ThemeToggle />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
