import { Link, useParams, useRouter } from "@tanstack/react-router"
import { CaretUpDownIcon, GearIcon, PencilSimpleIcon, ShieldIcon, SignOutIcon } from "@phosphor-icons/react"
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
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { MailboxSwitcher } from "@/components/mail/mailbox-switcher"
import { VIEW_META, VIEW_ORDER } from "@/components/mail/views"
import { authClient } from "@/lib/auth-client"
import { initials } from "@/lib/format"
import type { View } from "@/lib/mail-views"
import type { getSidebar } from "@/server/fns/mail"

type SidebarData = Awaited<ReturnType<typeof getSidebar>>

export function AppSidebar({ teamName, data }: { teamName: string; data: SidebarData }) {
  const params = useParams({ strict: false }) as { mailboxId?: string; view?: View }
  const router = useRouter()
  const current = data.mailboxes.find((m) => m.id === params.mailboxId) ?? data.mailboxes[0]

  return (
    <Sidebar>
      <SidebarHeader className="gap-2">
        {current && <MailboxSwitcher teamName={teamName} mailboxes={data.mailboxes} current={current} />}
        {current && (
          <Button
            className="w-full justify-start"
            size="lg"
            render={
              <Link
                to="/mail/$mailboxId/$view"
                params={{ mailboxId: current.id, view: params.view ?? "inbox" }}
                search={(prev: Record<string, unknown>) => ({ ...prev, compose: "new" })}
              />
            }
          >
            <PencilSimpleIcon data-icon="inline-start" />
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
                  const count = v === "inbox" ? current.unread : v === "drafts" ? current.drafts : 0
                  return (
                    <SidebarMenuItem key={v}>
                      <SidebarMenuButton
                        isActive={params.view === v}
                        render={<Link to="/mail/$mailboxId/$view" params={{ mailboxId: current.id, view: v }} />}
                      >
                        <meta.icon />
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
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger render={<SidebarMenuButton size="lg" />}>
                <Avatar className="size-7">
                  <AvatarFallback>{initials(data.user.name)}</AvatarFallback>
                </Avatar>
                <span className="flex min-w-0 flex-1 flex-col text-left leading-tight">
                  <span className="truncate text-xs font-medium">{data.user.name}</span>
                  <span className="truncate text-[0.625rem] text-muted-foreground">{data.user.email}</span>
                </span>
                <CaretUpDownIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" className="w-56">
                <div className="truncate px-2 py-1.5 text-xs text-muted-foreground">{data.user.email}</div>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => router.navigate({ to: "/settings" })}>
                  <GearIcon />
                  Settings
                </DropdownMenuItem>
                {data.user.role === "admin" && (
                  <DropdownMenuItem onClick={() => router.navigate({ to: "/admin/users" })}>
                    <ShieldIcon />
                    Admin
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={async () => {
                    await authClient.signOut()
                    await router.invalidate()
                    await router.navigate({ to: "/login" })
                  }}
                >
                  <SignOutIcon />
                  Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
