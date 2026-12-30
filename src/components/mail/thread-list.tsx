import { useEffect, useRef, useState } from "react"
import { Link, useNavigate, useParams, useRouter, useSearch } from "@tanstack/react-router"
import { ArchiveIcon, Attachment01Icon, Cancel01Icon, Delete02Icon, FilterHorizontalIcon, InboxIcon, Mail01Icon, MailOpen01Icon, PencilEdit01Icon, Search01Icon, StarIcon, Tag01Icon, Tick02Icon, UserAdd01Icon, ViewIcon } from "@hugeicons/core-free-icons"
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
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { AssignMenu } from "@/components/mail/assign-menu"
import { MailboxButton } from "@/components/mail/mailbox-switcher"
import { LabelChip, LabelDot, LabelPicker } from "@/components/mail/labels"
import { useMailData, useMailbox, useOpenHelp, useThreadOrder } from "@/components/mail/mail-context"
import { presenceSentence, usePresenceByThread } from "@/components/mail/presence"
import { PullToRefresh } from "@/components/mail/pull-to-refresh"
import { toastMove } from "@/components/mail/undo-move"
import { VIEW_META } from "@/components/mail/views"
import { isMobileNow, useIsMobile } from "@/hooks/use-mobile"
import { useRowGestures } from "@/hooks/use-row-gestures"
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
  const { mailboxes } = useMailData()
  const isMobile = useIsMobile()
  const shared = mailbox?.type === "shared"
  const presence = usePresenceByThread()
  const order = useThreadOrder()
  const openHelp = useOpenHelp()
  const confirm = useConfirm()
  const [older, setOlder] = useState<ThreadSummary[]>([])
  const [nextBefore, setNextBefore] = useState(initial.nextBefore)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadFailed, setLoadFailed] = useState(false)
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
    setLoadFailed(false)
    try {
      const page = await listThreads({ data: { mailboxId, view, q: q || undefined, before: nextBefore } })
      setOlder((o) => [...o, ...page.threads])
      setNextBefore(page.nextBefore)
    } catch {
      setLoadFailed(true)
      toast.error("Couldn't load older mail. Check your connection and try again.")
    } finally {
      setLoadingMore(false)
    }
  }

  // Phones load the next page as its button scrolls into view. After a failure
  // the button waits for a tap, so a lost connection doesn't retry in a loop.
  const olderRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = olderRef.current
    if (!isMobile || !el || loadingMore || loadFailed) return
    const observer = new IntersectionObserver(([entry]) => entry.isIntersecting && void loadMore())
    observer.observe(el)
    return () => observer.disconnect()
  }, [isMobile, nextBefore, loadingMore, loadFailed])

  async function bulk(action: ThreadAction, label: string, ids = [...selected]) {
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

  async function deleteForever(ids = [...selected]) {
    const n = ids.length
    const ok = await confirm({
      title: n === 1 ? "Delete this conversation forever?" : `Delete ${n} conversations forever?`,
      description: "The messages and their attachments are erased for everyone in this mailbox. You can't undo this.",
      action: "Delete forever",
    })
    if (ok) await bulk("delete_forever", "deleted", ids)
  }

  async function discardDrafts(ids = [...selected]) {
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
      "#": () =>
        view === "trash" || view === "spam"
          ? false
          : void (listsDrafts ? discardDrafts() : bulk("trash", "moved to trash")),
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

  /** What a swipe does here. Side is the direction the row moves. */
  const swipeActions = (t: ThreadSummary): SwipeActions => {
    const ids = [t.id]
    const left: SwipeActions["left"] =
      view === "trash" || view === "spam"
        ? { label: "Delete", icon: Delete02Icon, tone: "destructive", run: () => deleteForever(ids) }
        : listsDrafts
          ? { label: "Discard", icon: Delete02Icon, tone: "destructive", run: () => discardDrafts(ids) }
          : { label: "Trash", icon: Delete02Icon, tone: "destructive", run: () => bulk("trash", "moved to trash", ids) }
    const right: SwipeActions["right"] =
      view === "inbox"
        ? { label: "Archive", icon: ArchiveIcon, tone: "primary", run: () => bulk("archive", "archived", ids) }
        : view === "trash" || view === "archive"
          ? { label: "Inbox", icon: InboxIcon, tone: "primary", run: () => bulk("inbox", "moved to inbox", ids) }
          : view === "spam"
            ? { label: "Not spam", icon: InboxIcon, tone: "primary", run: () => bulk("not_spam", "moved to inbox", ids) }
            : listsDrafts
              ? undefined
              : t.unread
                ? {
                    label: "Read",
                    icon: MailOpen01Icon,
                    tone: "primary",
                    run: () => bulk("read", "marked read", ids),
                  }
                : {
                    label: "Unread",
                    icon: Mail01Icon,
                    tone: "primary",
                    run: () => bulk("unread", "marked unread", ids),
                  }
    return { left, right }
  }

  const clearButton = <IconAction label="Clear selection" onClick={() => setSelected(new Set())} icon={Cancel01Icon} />

  // On phones these sit in a bar at the bottom, in reach of a thumb.
  const selectionActions = (
    <>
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
        <IconAction label="Delete forever" onClick={() => deleteForever()} icon={Delete02Icon} />
      ) : listsDrafts ? (
        <IconAction label="Discard drafts" onClick={() => discardDrafts()} icon={Delete02Icon} />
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
    </>
  )

  const selectAll = (
    <Checkbox
      aria-label="Select all"
      checked={someChecked ? "indeterminate" : allChecked}
      onCheckedChange={(v) => setSelected(v ? new Set(threads.map((t) => t.id)) : new Set())}
    />
  )

  return (
    <>
      <div className="flex flex-col gap-2 pt-safe max-md:pb-2 md:border-b md:px-3 md:py-2">
        {/* Both headers render, and CSS picks one, so the server's page is already right on a phone. */}
        <div className="flex h-14 items-center gap-2 px-4 md:hidden">
          {hasSelection ? (
            <>
              <div className="-ml-2">{clearButton}</div>
              <span className="flex-1 text-lg font-semibold tabular-nums">{selected.size} selected</span>
              <label className="flex h-11 items-center gap-2.5 text-sm font-medium text-muted-foreground">
                All
                {selectAll}
              </label>
            </>
          ) : (
            <>
              <h1 className="flex min-w-0 flex-1 items-center gap-2.5 text-2xl font-bold tracking-tight">
                {label && <LabelDot color={label.color} className="size-3" />}
                <span className="truncate">{title}</span>
              </h1>
              {mailbox && <MailboxButton mailboxes={mailboxes} current={mailbox} />}
            </>
          )}
        </div>
        <div className="flex h-8 items-center gap-2 max-md:hidden">
          {hasSelection ? (
            <>
              {selectAll}
              <span className="text-xs text-muted-foreground">{selected.size} selected</span>
              <div className="ml-auto flex items-center">
                {!isMobile && selectionActions}
                {clearButton}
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
          className="relative max-md:px-4"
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
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  className="pr-14 pl-8 max-md:pr-20 max-md:pl-10 [&::-webkit-search-cancel-button]:hidden"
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
          <HugeiconsIcon icon={Search01Icon} strokeWidth={2} className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground max-md:left-7.5 max-md:size-4.5" />
          <div className="absolute top-1/2 right-1 flex -translate-y-1/2 items-center max-md:right-5.5">
            {q && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Clear search"
                onClick={() => runSearch("")}
              >
                <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button type="button" variant="ghost" size="icon-xs" aria-label="Search filters" />}
              >
                <HugeiconsIcon icon={FilterHorizontalIcon} strokeWidth={2} />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                <DropdownMenuGroup>
                  <DropdownMenuLabel>Filter</DropdownMenuLabel>
                  {QUICK_FILTERS.filter((f) => !f.sharedOnly || shared).map((f) => (
                    <DropdownMenuItem
                      key={f.token}
                      onClick={() => runSearch(addSearchToken(searchForm.getValues("search"), f.token))}
                    >
                      {f.label}
                      <span className="ml-auto font-mono text-[0.625rem] text-muted-foreground max-md:text-xs">
                        {f.token}
                      </span>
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
                          onClick={() =>
                            runSearch(addSearchToken(searchForm.getValues("search"), searchToken("label", l.name)))
                          }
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

      <PullToRefresh onRefresh={() => router.invalidate()} className={hasSelection ? undefined : "max-md:pb-20"}>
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
          <ul className="divide-y max-md:divide-border/60">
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
                selecting={hasSelection}
                swipe={swipeActions(t)}
                people={presence.get(t.id)}
                onCheck={() => toggle(t.id)}
              />
            ))}
          </ul>
        )}
        {nextBefore && (
          <div ref={olderRef} className="flex justify-center p-3">
            <Button variant="ghost" size="sm" onClick={loadMore} disabled={loadingMore}>
              {loadingMore && <Spinner data-icon="inline-start" />}
              Load older
            </Button>
          </div>
        )}
      </PullToRefresh>
      {isMobile && hasSelection && (
        <div
          data-selecting
          role="toolbar"
          aria-label="Selected conversations"
          className="absolute inset-x-0 bottom-0 z-20 border-t bg-background pb-safe"
        >
          <div className="flex h-14 items-center justify-around px-2">{selectionActions}</div>
        </div>
      )}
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

type SwipeAction = {
  label: string
  icon: IconData
  tone: "primary" | "destructive"
  run: () => Promise<unknown>
}
type SwipeActions = { left?: SwipeAction; right?: SwipeAction }

/** What shows behind a row while it's dragged aside. */
function SwipeBackdrop({ action, side }: { action: SwipeAction; side: "left" | "right" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "absolute inset-0 hidden items-center gap-2 px-6 text-sm font-medium text-white opacity-70 transition-opacity group-data-armed/row:opacity-100",
        action.tone === "destructive" ? "bg-destructive dark:text-background" : "bg-primary text-primary-foreground",
        side === "right" ? "group-data-[swipe=right]/row:flex" : "flex-row-reverse group-data-[swipe=left]/row:flex",
      )}
    >
      <HugeiconsIcon icon={action.icon} strokeWidth={2} className="size-6 transition-transform group-data-armed/row:scale-120" />
      {action.label}
    </span>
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
  selecting,
  swipe,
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
  /** Some conversations are selected, so a tap on a phone selects instead of opening. */
  selecting: boolean
  swipe: SwipeActions
  people?: PresenceEntry[]
  onCheck: () => void
}) {
  const senders = t.senders.length ? t.senders.join(", ") : "(no sender)"
  const unread = t.unread && !active
  const replying = people?.some((p) => p.state === "replying")
  const { row, content, handlers } = useRowGestures({
    onSwipe: selecting ? {} : { left: swipe.left?.run, right: swipe.right?.run },
    onLongPress: onCheck,
  })
  return (
    <li
      ref={row}
      id={`thread-row-${t.id}`}
      className="group/row relative touch-pan-y overflow-hidden max-md:select-none max-md:[-webkit-touch-callout:none]"
      {...handlers}
    >
      {swipe.right && <SwipeBackdrop action={swipe.right} side="right" />}
      {swipe.left && <SwipeBackdrop action={swipe.left} side="left" />}
      <div ref={content} className="relative bg-background">
        <div
          className={cn(
            "relative flex gap-2.5 px-3 py-2.5 hover:bg-muted/50 max-md:gap-3 max-md:px-4 max-md:py-3 max-md:active:bg-muted",
            active && "bg-primary/10 hover:bg-primary/10",
            checked && "bg-primary/5 max-md:bg-primary/10",
            cursor && "ring-2 ring-ring/50 ring-inset",
          )}
        >
          {/* Initials that turn into the checkbox on hover, focus, or once something is selected. */}
          <span className="relative z-10 mt-0.5 flex size-8 shrink-0 items-center justify-center max-md:hidden">
            <Checkbox
              aria-label={`Select ${t.subject || "conversation"}`}
              checked={checked}
              onCheckedChange={onCheck}
              className={cn(
                "peer after:-inset-2",
                !selecting && "opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100",
              )}
            />
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-0 flex items-center justify-center rounded-full bg-muted text-xs font-medium text-muted-foreground group-hover/row:opacity-0 peer-focus-visible:opacity-0",
                active && "bg-primary/15 text-primary",
                selecting && "opacity-0",
              )}
            >
              {initials(t.senders[0] ?? "?")}
            </span>
          </span>
          <button
            type="button"
            aria-label={`Select ${t.subject || "conversation"}`}
            aria-pressed={checked}
            onClick={onCheck}
            className={cn(
              "relative z-10 mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring/30 md:hidden",
              checked ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
            )}
          >
            {checked ? <HugeiconsIcon icon={Tick02Icon} strokeWidth={2.5} className="size-5" /> : initials(t.senders[0] ?? "?")}
          </button>
          <Link
            to="/mail/$mailboxId/$view/$threadId"
            params={{ mailboxId, view, threadId: t.id }}
            search={{ q }}
            draggable={false}
            onClick={(e) => {
              if (!selecting || !isMobileNow()) return
              e.preventDefault()
              onCheck()
            }}
            className="flex min-w-0 flex-1 flex-col gap-0.5 outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            <span className="flex items-center gap-2">
              {unread && <span className="size-1.5 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
              {/* Labels follow the name, which gives way when there isn't room for both. */}
              <span className="flex min-w-0 flex-1 items-center gap-1.5">
                <span
                  className={cn(
                    "min-w-0 truncate text-sm max-md:text-base",
                    unread ? "font-semibold" : "text-foreground/80",
                  )}
                >
                  {senders}
                  {t.messageCount > 1 && (
                    <span className="ml-1 text-xs font-normal text-muted-foreground">{t.messageCount}</span>
                  )}
                </span>
                {t.labels.slice(0, 2).map((l) => (
                  <LabelChip key={l.id} label={l} className="max-w-20" />
                ))}
                {t.labels.length > 2 && (
                  <span className="shrink-0 text-[0.625rem] text-muted-foreground max-md:text-xs">+{t.labels.length - 2}</span>
                )}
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
              <span
                suppressHydrationWarning
                className={cn(
                  "shrink-0 text-xs max-md:text-[0.8125rem]",
                  unread ? "font-medium text-primary" : "text-muted-foreground",
                )}
              >
                {formatListDate(t.lastMessageAt)}
              </span>
            </span>
            <span
              className={cn(
                "truncate text-xs max-md:text-[0.9375rem]",
                unread ? "font-medium" : "text-foreground/80",
              )}
            >
              {t.hasDraft && <span className="mr-1 text-destructive">Draft</span>}
              {t.subject || "(no subject)"}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground max-md:text-sm">{t.snippet}</span>
              {t.hasAttachments && (
                <HugeiconsIcon icon={Attachment01Icon} strokeWidth={2}
                  className="size-3 shrink-0 text-muted-foreground max-md:size-4"
                  aria-label="Has attachments"
                />
              )}
              {t.starred && (
                <HugeiconsIcon icon={StarIcon} strokeWidth={2} className="size-3 shrink-0 fill-current text-amber-500 max-md:size-4" aria-label="Starred" />
              )}
              {t.status === "closed" && (
                <Badge variant="outline" className="h-4 px-1 text-[0.625rem]">
                  Closed
                </Badge>
              )}
              {t.assigneeName && (
                <span title={`Assigned to ${t.assigneeName}`} className="shrink-0">
                  <Avatar className={cn("size-4 max-md:size-5", t.assigneeId === meId && "ring-1 ring-primary")}>
                    <AvatarFallback className="text-[0.4375rem] max-md:text-[0.5rem]">
                      {initials(t.assigneeName)}
                    </AvatarFallback>
                  </Avatar>
                </span>
              )}
            </span>
          </Link>
        </div>
      </div>
    </li>
  )
}
