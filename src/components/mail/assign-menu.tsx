import { Tick02Icon, UserMinus01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { initials } from "@/lib/format"

type Member = { id: string; name: string; email: string }

export function AssignMenu({
  members,
  meId,
  assigneeId,
  onAssign,
  trigger,
  open,
  onOpenChange,
}: {
  members: Member[]
  meId: string
  /** Current assignee; undefined when several conversations with different assignees are targeted. */
  assigneeId: string | null | undefined
  onAssign: (userId: string | null) => void
  trigger: React.ReactElement
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const me = members.find((m) => m.id === meId)
  const others = members.filter((m) => m.id !== meId)
  const item = (m: Member, label: string) => (
    <DropdownMenuItem key={m.id} onClick={() => onAssign(m.id)}>
      <Avatar className="size-5">
        <AvatarFallback className="text-[0.5rem]">{initials(m.name)}</AvatarFallback>
      </Avatar>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {assigneeId === m.id && <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} className="text-muted-foreground" />}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu open={open} onOpenChange={onOpenChange}>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Assign to</DropdownMenuLabel>
          {me && item(me, `Me (${me.name})`)}
          {others.map((m) => item(m, m.name))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={() => onAssign(null)} disabled={assigneeId === null}>
          <HugeiconsIcon icon={UserMinus01Icon} strokeWidth={2} />
          Unassign
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
