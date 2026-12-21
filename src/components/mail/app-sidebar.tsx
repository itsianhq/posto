import { Link, useParams, useRouter } from "@tanstack/react-router"
import {
  CaretUpDownIcon,
  PencilSimpleIcon,
  SignOutIcon,
  UserIcon,
  UsersThreeIcon,
} from "@phosphor-icons/react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { VIEW_META, VIEW_ORDER } from "@/components/mail/views"
import { authClient } from "@/lib/auth-client"
import { initials } from "@/lib/format"
import type { getSidebar } from "@/server/fns/mail"
import type { View } from "@/lib/mail-views"

type SidebarData = Awaited<ReturnType<typeof getSidebar>>

export function AppSidebar({ teamName, data }: { teamName: string; data: SidebarData }) {
  const params = useParams({ strict: false }) as { mailboxId?: string; view?: View }
  const router = useRouter()
  const current = data.mailboxes.find((m) => m.id === params.mailboxId) ?? data.mailboxes[0]

  return (
    <Sidebar>
      <SidebarHeader className="gap-3">
        <div className="flex items-center justify-between px-2 pt-1">
          <span className="truncate text-sm font-semibold">{teamName}</span>
        </div>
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
        <SidebarGroup>
          <SidebarGroupLabel>Mailboxes</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {data.mailboxes.map((m) => {
                const Icon = m.type === "shared" ? UsersThreeIcon : UserIcon
                return (
                  <SidebarMenuItem key={m.id}>
                    <SidebarMenuButton
                      isActive={m.id === current?.id}
                      tooltip={m.address}
                      render={
                        <Link to="/mail/$mailboxId/$view" params={{ mailboxId: m.id, view: "inbox" }} />
                      }
                    >
                      <Icon />
                      <span className="truncate">{m.type === "shared" ? m.displayName : m.address}</span>
                    </SidebarMenuButton>
                    {m.unread > 0 && <SidebarMenuBadge>{m.unread}</SidebarMenuBadge>}
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {current && (
          <SidebarGroup>
            <SidebarGroupLabel className="truncate">{current.address}</SidebarGroupLabel>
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
                <DropdownMenuLabel>{data.user.email}</DropdownMenuLabel>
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
