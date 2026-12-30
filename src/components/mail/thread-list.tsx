import { useEffect, useRef, useState } from "react"
import { Link, useNavigate, useParams, useRouter, useSearch } from "@tanstack/react-router"
import { ArchiveIcon, Attachment01Icon, Cancel01Icon, Delete02Icon, FilterHorizontalIcon, InboxIcon, Mail01Icon, MailOpen01Icon, PencilEdit01Icon, Search01Icon, StarIcon, Tag01Icon, UserAdd01Icon, ViewIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { type IconData } from "@/lib/icons"
import { cn } from "cn"
import { Controller, useForm } from "react-hook-form"
import { useConfirm } from "@/components/confirm"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AssignMenu } from "@/components/mail/assign-menu"
import { LabelChip, LabelDot, LabelPicker } from "@/components/mail/labels"
import { useMailbox, useOpenHelp, useThreadOrder } from "@/components/mail/mail-context"
import { presenceSentence, usePresenceByThread } from "@/components/mail/presence"
import { toastMove } from "@/components/mail/undo-move"
import { VIEW_META } from "@/components/mail/views"
import { useShortcuts } from "@/hooks/use-shortcuts"
import { formatListDate, initials } from "@/lib/format"
import { addSearchToken, searchToken, soleLabel } from "@/lib/search-query"
import type { PresenceEntry } from "@/server/realtime/mailbox-presence"
import { setThreadLabels } from "@/server/fns/labels"
import { listThreads, threadAction, type ThreadAction, type ThreadSummary, type View } from "@/server/fns/mail"
import { assignThreads } from "@/server/fns/team"

type Page = Awaited<ReturnType<typeof listThreads>>

const QUICK_FILTERS: Array<{ token: string; label: string; sharedOnly?: boolean }> = [
  { token: "is:unread", label: "Unread" },
  { token: "is:starred", label: "Starred" },
  { token: "has:attachment", label: "Has attachment" },
  { token: "assignee:me", label: "Assigned to me", sharedOnly: true },
  { token: "is:unassigned", label: "Unassigned", sharedOnly: true },
  { token: "is:open", label: "Open", sharedOnly: true },
  { token: "is:closed", label: "Closed", sharedOnly: true },
  { token: "has:note", label: "Has internal notes", sharedOnly: true },
  { token: "in:anywhere", label: "Include trash and spam" },
]

/** Bulk actions that change a row in place; every other action removes it from the list. */
const OLDER_PATCH: Partial<Record<ThreadAction, Partial<ThreadSummary>>> = {
  read: { unread: false },
  unread: { unread: true },
  star: { starred: true },
  unstar: { starred: false },
}

export function ThreadList({
  mailboxId,
  view,
  q,
  initial,
}: {
  mailboxId: string
  view: View
  q?: string
  initial: Page
}) {
  const router = useRouter()
  const navigate = useNavigate()
  const params = useParams({ strict: false }) as { threadId?: string }
  const { compose } = useSearch({ strict: false })
  const { user, mailbox } = useMailbox(mailboxId)
  const shared = mailbox?.type === "shared"
  const presence = usePresenceByThread()
  const order = useThreadOrder()
  const openHelp = useOpenHelp()
  const confirm = useConfirm()
  const [older, setOlder] = useState<ThreadSummary[]>([])
  const [nextBefore, setNextBefore] = useState(initial.nextBefore)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [cursor, setCursor] = useState<string | null>(null)
  const [labelsOpen, setLabelsOpen] = useState(false)
  const searchForm = useForm({ defaultValues: { search: q ?? "" } })
  const searchInput = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (older.length === 0) setNextBefore(initial.nextBefore)
  }, [initial, older.length])

  const seen = new Set(initial.threads.map((t) => t.id))
  const threads = [...initial.threads, ...older.filter((t) => !seen.has(t.id))]
  order.current = threads.map((t) => t.id)
  const allChecked = threads.length > 0 && threads.every((t) => selected.has(t.id))
  const someChecked = selected.size > 0 && !allChecked
  const selectedThreads = threads.filter((t) => selected.has(t.id))

  // Drop selections that left the list (archived elsewhere, for example).
  useEffect(() => {
    setSelected((s) => {
      const ids = new Set(threads.map((t) => t.id))
      const next = new Set([...s].filter((id) => ids.has(id)))
      return next.size === s.size ? s : next
    })
  }, [initial])

  // Pages loaded with "Load older" aren't refetched, so mirror the read state here.
  useEffect(() => {
    if (!params.threadId) return
    setOlder((o) => o.map((t) => (t.id === params.threadId && t.unread ? { ...t, unread: false } : t)))
  }, [params.threadId])

  async function loadMore() {
    if (!nextBefore) return
    setLoadingMore(true)
    try {
      const page = await listThreads({ data: { mailboxId, view, q: q || undefined, before: nextBefore } })
      setOlder((o) => [...o, ...page.threads])
      setNextBefore(page.nextBefore)
    } finally {
      setLoadingMore(false)
    }
  }

  async function bulk(action: ThreadAction, label: string) {
    const ids = [...selected]
    if (ids.length === 0) return
    try {
      const { move, discardedDraftIds } = await threadAction({ data: { mailboxId, threadIds: ids, action } })
      if (compose && discardedDraftIds.includes(compose)) await closeComposer()
      const removed = older.filter((t) => ids.includes(t.id))
      setSelected(new Set())
      setOlder((o) => {
        const patch = OLDER_PATCH[action]
        return patch
          ? o.map((t) => (ids.includes(t.id) ? { ...t, ...patch } : t))
          : o.filter((t) => !ids.includes(t.id))
      })
      await router.invalidate()
      toastMove(`${ids.length} conversation${ids.length > 1 ? "s" : ""} ${label}`, {
        mailboxId,
        move,
        onUndone: async () => {
          // Older pages aren't refetched, so put their rows back by hand.
          setOlder((o) => {
            const missing = removed.filter((t) => !o.some((x) => x.id === t.id))
            return [...o, ...missing].sort((a, b) => b.lastMessageAt - a.lastMessageAt)
          })
          await router.invalidate()
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  const closeComposer = () =>
    navigate({ to: ".", search: (prev: Record<string, unknown>) => ({ ...prev, compose: undefined }), replace: true })

  async function deleteForever() {
    const n = selected.size
    const ok = await confirm({
      title: n === 1 ? "Delete this conversation forever?" : `Delete ${n} conversations forever?`,
      description: "The messages and their attachments are erased for everyone in this mailbox. You can't undo this.",
      action: "Delete forever",
    })
    if (ok) await bulk("delete_forever", "deleted")
  }

  async function discardDrafts() {
    const ids = [...selected]
    if (ids.length === 0) return
    const ok = await confirm({
      title: ids.length === 1 ? "Discard this draft?" : `Discard ${ids.length} drafts?`,
      description: "What you wrote is deleted. You can't undo this.",
      action: "Discard",
    })
    if (!ok) return
    try {
      const { discardedDraftIds } = await threadAction({
        data: { mailboxId, threadIds: ids, action: "discard_drafts" },
      })
      setSelected(new Set())
      setOlder((o) => o.filter((t) => !ids.includes(t.id)))
      // Close the draft if it's the one open in the reader or the composer.
      if (params.threadId && ids.includes(params.threadId)) {
        await navigate({ to: "/mail/$mailboxId/$view", params: { mailboxId, view }, search: { q } })
      }
      if (compose && discardedDraftIds.includes(compose)) await closeComposer()
      await router.invalidate()
      const n = discardedDraftIds.length
      toast(`${n} draft${n === 1 ? "" : "s"} discarded`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  async function bulkLabels(change: { add: string[]; remove: string[] }) {
    const ids = [...selected]
    if (ids.length === 0) return
    try {
      await setThreadLabels({ data: { mailboxId, threadIds: ids, ...change } })
      setOlder([])
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  async function bulkAssign(userId: string | null) {
    const ids = [...selected]
    if (ids.length === 0) return
    try {
      await assignThreads({ data: { mailboxId, threadIds: ids, assigneeUserId: userId } })
      setOlder([])
      await router.invalidate()
      const who = userId === user.id ? "you" : mailbox?.members.find((m) => m.id === userId)?.name
      toast(userId ? `Assigned ${ids.length} to ${who ?? "teammate"}` : `Unassigned ${ids.length}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  function runSearch(query: string) {
    searchForm.setValue("search", query)
    void navigate({
      to: "/mail/$mailboxId/$view",
      params: { mailboxId, view },
      search: { q: query.trim() || undefined },
    })
  }

  const open = (id: string) =>
    navigate({ to: "/mail/$mailboxId/$view/$threadId", params: { mailboxId, view, threadId: id }, search: { q } })

  const focusRow = (id: string) => document.getElementById(`thread-row-${id}`)?.scrollIntoView({ block: "nearest" })

  /** Moves through the list: opens the next conversation if one is open, else moves the cursor. */
  function step(delta: 1 | -1) {
    if (threads.length === 0) return
    const from = params.threadId ?? cursor
    const i = from ? threads.findIndex((t) => t.id === from) : -1
    const next = threads[i < 0 ? 0 : Math.min(threads.length - 1, Math.max(0, i + delta))]
    focusRow(next.id)
    if (params.threadId) void open(next.id)
    else setCursor(next.id)
  }

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  useShortcuts({
    j: () => step(1),
    k: () => step(-1),
    o: () => (cursor && !params.threadId ? void open(cursor) : false),
    Enter: () => (cursor && !params.threadId ? void open(cursor) : false),
    x: () => {
      const id = params.threadId ?? cursor ?? threads[0]?.id
      if (!id) return false
      toggle(id)
      if (!params.threadId) setCursor(id)
    },
    "* a": () => setSelected(new Set(threads.map((t) => t.id))),
    "* n": () => setSelected(new Set()),
    "/": () => {
      searchInput.current?.focus()
      searchInput.current?.select()
    },
  })

  // When conversations are selected, action keys apply to them rather than the open one.
  const hasSelection = selected.size > 0
  // A search from the drafts view lists whole conversations, so only the plain view discards.
  const listsDrafts = view === "drafts" && !q
  useShortcuts(
    {
      e: () => (view === "inbox" ? void bulk("archive", "archived") : false),
      "#": () => (view === "trash" || view === "spam" ? false : void (listsDrafts ? discardDrafts() : bulk("trash", "moved to trash"))),
      "!": () => (view === "spam" || listsDrafts ? false : void bulk("spam", "reported as spam")),
      U: () => void bulk("unread", "marked unread"),
      I: () => void bulk("read", "marked read"),
      s: () => void bulk(selectedThreads.every((t) => t.starred) ? "unstar" : "star", "updated"),
      l: () => setLabelsOpen(true),
      Escape: () => setSelected(new Set()),
    },
    { enabled: hasSelection, priority: 1 },
  )

  const labelName = soleLabel(q)
  const label = labelName ? mailbox?.labels.find((l) => l.name.toLowerCase() === labelName.toLowerCase()) : null
  const title = labelName ? (label?.name ?? labelName) : q ? "Search" : VIEW_META[view].label

  const appliedCounts: Record<string, number> = {}
  for (const t of selectedThreads) for (const l of t.labels) appliedCounts[l.id] = (appliedCounts[l.id] ?? 0) + 1
  const selectedAssignees = new Set(selectedThreads.map((t) => t.assigneeId))
  const commonAssignee = selectedAssignees.size === 1 ? [...selectedAssignees][0] : undefined

  return (
    <>
      <div className="flex flex-col gap-2 border-b px-3 py-2">
        <div className="flex h-8 items-center gap-2">
          <SidebarTrigger className="md:hidden" />
          {hasSelection ? (
            <>
              <Checkbox
                aria-label="Select all"
                checked={someChecked ? "indeterminate" : allChecked}
                onCheckedChange={(v) => setSelected(v ? new Set(threads.map((t) => t.id)) : new Set())}
              />
              <span className="text-xs text-muted-foreground">{selected.size} selected</span>
              <div className="ml-auto flex items-center">
                {view === "inbox" ? (
                  <IconAction label="Archive" onClick={() => bulk("archive", "archived")} icon={ArchiveIcon} />
                ) : view !== "trash" && view !== "spam" ? null : (
                  <IconAction
                    label={view === "spam" ? "Not spam" : "Move to inbox"}
                    onClick={() => bulk(view === "spam" ? "not_spam" : "inbox", "moved to inbox")}
                    icon={InboxIcon}
                  />
                )}
                {view === "trash" || view === "spam" ? (
                  <IconAction label="Delete forever" onClick={deleteForever} icon={Delete02Icon} />
                ) : listsDrafts ? (
                  <IconAction label="Discard drafts" onClick={discardDrafts} icon={Delete02Icon} />
                ) : (
                  <IconAction label="Move to trash" onClick={() => bulk("trash", "moved to trash")} icon={Delete02Icon} />
                )}
                <IconAction label="Mark as read" onClick={() => bulk("read", "marked read")} icon={MailOpen01Icon} />
                <IconAction label="Mark as unread" onClick={() => bulk("unread", "marked unread")} icon={Mail01Icon} />
                <LabelPicker
                  mailboxId={mailboxId}
                  labels={mailbox?.labels ?? []}
                  applied={appliedCounts}
                  total={selectedThreads.length}
                  onChange={bulkLabels}
                  open={labelsOpen}
                  onOpenChange={setLabelsOpen}
                  trigger={<IconAction label="Label" icon={Tag01Icon} />}
                />
                {shared && (
                  <AssignMenu
                    members={mailbox.members}
                    meId={user.id}
                    assigneeId={commonAssignee}
                    onAssign={bulkAssign}
                    trigger={<IconAction label="Assign" icon={UserAdd01Icon} />}
                  />
                )}
                <IconAction label="Clear selection" onClick={() => setSelected(new Set())} icon={Cancel01Icon} />
              </div>
            </>
          ) : (
            <h1 className="flex min-w-0 items-center gap-2 text-sm font-medium">
              {label && <LabelDot color={label.color} />}
              <span className="truncate">{title}</span>
            </h1>
          )}
        </div>
        <form
          role="search"
          className="relative"
          onSubmit={searchForm.handleSubmit(({ search }) => runSearch(search))}
        >
          <Controller
            name="search"
            control={searchForm.control}
            render={({ field }) => (
              <Field>
                <FieldLabel htmlFor="mail-search" className="sr-only">
                  Search mail
                </FieldLabel>
                <Input
                  {...field}
                  ref={(el) => {
                    field.ref(el)
                    searchInput.current = el
                  }}
                  id="mail-search"
                  placeholder="Search mail"
                  className="pr-14 pl-7"
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.currentTarget.blur()
                      if (q) runSearch("")
                    }
                  }}
                />
              </Field>
            )}
          />
          <HugeiconsIcon icon={Search01Icon} strokeWidth={2} className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <div className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center">
            {q && (
              <Button type="button" variant="ghost" size="icon-xs" aria-label="Clear search" onClick={() => runSearch("")}>
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button type="button" variant="ghost" size="icon-xs" aria-label="Search filters" />}>
                <HugeiconsIcon icon={FilterHorizontalIcon} strokeWidth={2} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Filter</DropdownMenuLabel>
                  {QUICK_FILTERS.filter((f) => !f.sharedOnly || shared).map((f) => (
                    <DropdownMenuItem
                      key={f.token}
                      onClick={() => runSearch(addSearchToken(searchForm.getValues("search"), f.token))}
                    >
                      {f.label}
                      <span className="ml-auto font-mono text-[0.625rem] text-muted-foreground">{f.token}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                {(mailbox?.labels.length ?? 0) > 0 && (
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger>
                      <HugeiconsIcon icon={Tag01Icon} strokeWidth={2} />
                      Label
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-48">
                      {mailbox!.labels.map((l) => (
                        <DropdownMenuItem
                          key={l.id}
                          onClick={() => runSearch(addSearchToken(searchForm.getValues("search"), searchToken("label", l.name)))}
                        >
                          <LabelDot color={l.color} />
                          <span className="truncate">{l.name}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={openHelp}>All search operators…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </form>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {threads.length === 0 ? (
          <Empty className="h-full">
            <EmptyHeader>
              <EmptyTitle>{q ? "No results" : `${VIEW_META[view].label} is empty`}</EmptyTitle>
              <EmptyDescription>
                {q
                  ? "Try different words or remove a filter. Search covers every folder except trash and spam."
                  : view === "inbox"
                    ? "New mail will show up here as it arrives."
                    : "Nothing here yet."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul className="divide-y">
            {threads.map((t) => (
              <ThreadRow
                key={t.id}
                thread={t}
                mailboxId={mailboxId}
                view={view}
                q={q}
                meId={user.id}
                active={params.threadId === t.id}
                cursor={!params.threadId && cursor === t.id}
                checked={selected.has(t.id)}
                people={presence.get(t.id)}
                onCheck={() => toggle(t.id)}
              />
            ))}
          </ul>
        )}
        {nextBefore && (
          <div className="flex justify-center p-3">
            <Button variant="ghost" size="sm" onClick={loadMore} disabled={loadingMore}>
              {loadingMore && <Spinner data-icon="inline-start" />}
              Load older
            </Button>
          </div>
        )}
      </div>
    </>
  )
}

function IconAction({
  label,
  icon: Icon,
  onClick,
  ...rest
}: {
  label: string
  icon: IconData
  onClick?: () => void
} & Omit<React.ComponentProps<typeof Button>, "onClick">) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} {...rest} />}>
        <HugeiconsIcon icon={Icon} strokeWidth={2} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function ThreadRow({
  thread: t,
  mailboxId,
  view,
  q,
  meId,
  active,
  cursor,
  checked,
  people,
  onCheck,
}: {
  thread: ThreadSummary
  mailboxId: string
  view: View
  q?: string
  meId: string
  active: boolean
  cursor: boolean
  checked: boolean
  people?: PresenceEntry[]
  onCheck: () => void
}) {
  const senders = t.senders.length ? t.senders.join(", ") : "(no sender)"
  const unread = t.unread && !active
  const replying = people?.some((p) => p.state === "replying")
  return (
    <li
      id={`thread-row-${t.id}`}
      className={cn(
        "group relative flex gap-2 px-3 py-2.5 hover:bg-muted/50",
        active && "bg-primary/10 hover:bg-primary/10",
        checked && "bg-primary/5",
        cursor && "ring-2 ring-ring/50 ring-inset",
      )}
    >
      <Checkbox
        aria-label={`Select ${t.subject || "conversation"}`}
        checked={checked}
        onCheckedChange={onCheck}
        className="relative z-10 mt-0.5"
      />
      <Link
        to="/mail/$mailboxId/$view/$threadId"
        params={{ mailboxId, view, threadId: t.id }}
        search={{ q }}
        className="flex min-w-0 flex-1 flex-col gap-0.5 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring"
      >
        <span className="flex items-center gap-2">
          {unread && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
          <span className={cn("min-w-0 flex-1 truncate text-sm", unread ? "font-semibold" : "text-foreground/80")}>
            {senders}
            {t.messageCount > 1 && <span className="ml-1 text-xs font-normal text-muted-foreground">{t.messageCount}</span>}
          </span>
          {people && people.length > 0 && (
            <span
              className={cn(
                "flex shrink-0 items-center gap-0.5 text-[0.625rem]",
                replying ? "text-amber-600 dark:text-amber-400" : "text-muted-foreground",
              )}
              title={presenceSentence(people) ?? undefined}
            >
              {replying ? <HugeiconsIcon icon={PencilEdit01Icon} strokeWidth={2} className="size-3" /> : <HugeiconsIcon icon={ViewIcon} strokeWidth={2} className="size-3" />}
              <span className="max-w-16 truncate">{people.map((p) => p.name.split(" ")[0]).join(", ")}</span>
            </span>
          )}
          <span suppressHydrationWarning className={cn("shrink-0 text-xs", unread ? "font-medium text-primary" : "text-muted-foreground")}>
            {formatListDate(t.lastMessageAt)}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-1">
          {t.labels.slice(0, 3).map((l) => (
            <LabelChip key={l.id} label={l} />
          ))}
          {t.labels.length > 3 && <span className="text-[0.625rem] text-muted-foreground">+{t.labels.length - 3}</span>}
          <span className={cn("min-w-0 truncate text-xs", unread ? "font-medium" : "text-foreground/80")}>
            {t.hasDraft && <span className="mr-1 text-destructive">Draft</span>}
            {t.subject || "(no subject)"}
          </span>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{t.snippet}</span>
          {t.hasAttachments && <HugeiconsIcon icon={Attachment01Icon} strokeWidth={2} className="size-3 shrink-0 text-muted-foreground" aria-label="Has attachments" />}
          {t.starred && <HugeiconsIcon icon={StarIcon} strokeWidth={2} className="fill-current size-3 shrink-0 text-amber-500" aria-label="Starred" />}
          {t.status === "closed" && (
            <Badge variant="outline" className="h-4 px-1 text-[0.625rem]">Closed</Badge>
          )}
          {t.assigneeName && (
            <span title={`Assigned to ${t.assigneeName}`} className="shrink-0">
              <Avatar className={cn("size-4", t.assigneeId === meId && "ring-1 ring-primary")}>
                <AvatarFallback className="text-[0.4375rem]">{initials(t.assigneeName)}</AvatarFallback>
              </Avatar>
            </span>
          )}
        </span>
      </Link>
    </li>
  )
}
