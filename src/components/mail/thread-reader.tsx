import { useEffect, useRef, useState } from "react"
import { Link, useNavigate, useRouter, useSearch } from "@tanstack/react-router"
import { ArchiveIcon, ArrowLeft02Icon, Attachment01Icon, CheckmarkCircle02Icon, Delete02Icon, Download01Icon, Image01Icon, InboxIcon, Mail01Icon, MoreVerticalIcon, PencilEdit02Icon, ReplyAllIcon, ReplyIcon, SecurityWarningIcon, SpamIcon, StarIcon, StickyNote01Icon, Tag01Icon, UserAdd01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { ForwardMailIcon, type IconData } from "@/lib/icons"
import { cn } from "cn"
import { useConfirm } from "@/components/confirm"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { EmailFrame } from "@/components/mail/email-frame"
import { AssignMenu } from "@/components/mail/assign-menu"
import { LabelChip, LabelPicker } from "@/components/mail/labels"
import { neighborAfterRemoval, useMailbox, useThreadOrder } from "@/components/mail/mail-context"
import { NoteCard, NoteComposer } from "@/components/mail/notes"
import { presenceSentence, useReportPresence, useThreadPresence } from "@/components/mail/presence"
import { toastMove } from "@/components/mail/undo-move"
import { Composer, MOBILE_COMPOSER, type ComposerHandle } from "@/components/compose/composer"
import { Spinner } from "@/components/ui/spinner"
import { isMobileNow, useIsMobile } from "@/hooks/use-mobile"
import { useShortcuts } from "@/hooks/use-shortcuts"
import { getDraft, prepareDraft, type DraftView } from "@/server/fns/compose"
import { setThreadLabels } from "@/server/fns/labels"
import { assignThreads } from "@/server/fns/team"
import { displayName, formatBytes, formatFullDate, formatListDate, initials } from "@/lib/format"
import { searchToken } from "@/lib/search-query"
import {
  markThreadRead,
  threadAction,
  type MessageView,
  type ThreadAction,
  type View,
  type getThread,
} from "@/server/fns/mail"

type ThreadData = Awaited<ReturnType<typeof getThread>>

type TimelineItem =
  | { kind: "message"; date: number; message: MessageView }
  | { kind: "note"; date: number; note: ThreadData["notes"][number] }

export function ThreadReader({ data, mailboxId, view }: { data: ThreadData; mailboxId: string; view: View }) {
  const router = useRouter()
  const navigate = useNavigate()
  const { q, compose } = useSearch({ strict: false })
  const { user, mailbox } = useMailbox(mailboxId)
  const order = useThreadOrder()
  const confirm = useConfirm()
  const { thread, messages, notes } = data
  const shared = thread.shared
  const sent = messages.filter((m) => !m.isDraft)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(sent.slice(-1).map((m) => m.id)))
  const [draft, setDraft] = useState<DraftView | null>(null)
  const composer = useRef<ComposerHandle>(null)
  const isMobile = useIsMobile()
  const [opening, setOpening] = useState(false)
  const [noting, setNoting] = useState(false)
  const [labelsOpen, setLabelsOpen] = useState(false)
  const [assignOpen, setAssignOpen] = useState(false)
  // A draft that's open in the floating composer is edited there, not here as well.
  const existingDraftId = data.draftIds.find((id) => id !== compose)
  const inComposer = Boolean(compose && data.draftIds.includes(compose))

  // How many messages there were when this reply started, to spot ones that arrive meanwhile.
  const [baseline, setBaseline] = useState<number | null>(null)
  useEffect(() => {
    setBaseline((b) => (draft ? (b ?? sent.length) : null))
  }, [draft])
  const arrivedWhileWriting = draft && baseline !== null ? sent.slice(baseline) : []

  // Opening the conversation, or a new message arriving while it's open, marks it read.
  const latestMessageId = sent.at(-1)?.id
  useEffect(() => {
    if (!latestMessageId) return
    markThreadRead({ data: { threadId: thread.id } })
      .then((r) => (r.changed ? router.invalidate() : undefined))
      .catch(() => {})
  }, [thread.id, latestMessageId, router])

  const people = useThreadPresence(thread.id)
  const othersReplying = people.filter((p) => p.state === "replying")
  useReportPresence(thread.id, draft ? "replying" : "viewing")

  useEffect(() => {
    if (!existingDraftId || draft) return
    // The composer covers the whole screen on phones, so there it waits for "Continue draft".
    if (isMobileNow() && sent.length > 0) return
    let cancelled = false
    getDraft({ data: { draftId: existingDraftId } })
      .then((d) => !cancelled && setDraft(d))
      .catch(() => {}) // Sent or discarded a moment ago.
    return () => {
      cancelled = true
    }
  }, [existingDraftId])

  async function startReply(mode: "reply" | "reply_all" | "forward", sourceMessageId: string) {
    if (draft) {
      toast("Finish or discard the draft you're writing first.")
      return
    }
    setOpening(true)
    try {
      setDraft(await prepareDraft({ data: { mailboxId: thread.mailboxId, mode, sourceMessageId } }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setOpening(false)
    }
  }

  async function continueDraft() {
    if (!existingDraftId) return
    setOpening(true)
    try {
      setDraft(await getDraft({ data: { draftId: existingDraftId } }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setOpening(false)
    }
  }

  function closeComposer() {
    setDraft(null)
    if (sent.length === 0) void toList()
    void router.invalidate()
  }

  /** Leaves the full-screen composer and keeps what was written. */
  async function putDraftAside() {
    const result = await composer.current?.flush()
    if (result === "error") {
      toast.error("Couldn't save this draft. Check your connection and try again.")
      return
    }
    closeComposer()
    if (result === "saved") toast("Draft saved")
  }

  const last = sent.at(-1)
  const canReplyAll = last ? last.to.length + last.cc.length > 1 : false

  const toList = () => navigate({ to: "/mail/$mailboxId/$view", params: { mailboxId, view }, search: { q } })

  /** After the conversation leaves this view, show the next one (or the list). */
  const advance = () => {
    const next = neighborAfterRemoval(order.current, thread.id)
    return next
      ? navigate({ to: "/mail/$mailboxId/$view/$threadId", params: { mailboxId, view, threadId: next }, search: { q } })
      : toList()
  }

  async function act(action: ThreadAction, label: string, leave: "advance" | "list" | false) {
    try {
      const { move, discardedDraftIds } = await threadAction({ data: { mailboxId, threadIds: [thread.id], action } })
      toastMove(label, { mailboxId, move, onUndone: () => router.invalidate() })
      if (leave === "advance") await advance()
      else if (leave === "list") await toList()
      if (compose && discardedDraftIds.includes(compose)) {
        await navigate({
          to: ".",
          search: (prev: Record<string, unknown>) => ({ ...prev, compose: undefined }),
          replace: true,
        })
      }
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  async function assign(userId: string | null) {
    try {
      await assignThreads({ data: { mailboxId, threadIds: [thread.id], assigneeUserId: userId } })
      const who = mailbox?.members.find((m) => m.id === userId)
      toast(
        userId === null
          ? "Unassigned"
          : userId === user.id
            ? "Assigned to you"
            : `Assigned to ${who?.name ?? "teammate"}`,
      )
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  async function changeLabels(change: { add: string[]; remove: string[] }) {
    try {
      await setThreadLabels({ data: { mailboxId, threadIds: [thread.id], ...change } })
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  // A thread that is only an unsent draft has nothing to move to trash, so discard it.
  async function trash() {
    if (sent.length > 0) return act("trash", "Moved to trash", "advance")
    const ok = await confirm({
      title: "Discard this draft?",
      description: "What you wrote is deleted. You can't undo this.",
      action: "Discard",
    })
    if (ok) await act("discard_drafts", "Draft discarded", "advance")
  }
  async function deleteForever() {
    const ok = await confirm({
      title: "Delete this conversation forever?",
      description: "The messages and their attachments are erased for everyone in this mailbox. You can't undo this.",
      action: "Delete forever",
    })
    if (ok) await act("delete_forever", "Deleted forever", "advance")
  }
  const inTrashOrSpam = thread.folder === "trash" || thread.folder === "spam"
  const toggleStatus = () =>
    act(thread.status === "closed" ? "reopen" : "close", thread.status === "closed" ? "Reopened" : "Closed", false)

  useShortcuts({
    e: () => (thread.folder === "inbox" ? void act("archive", "Archived", "advance") : false),
    "#": () => (inTrashOrSpam ? false : void trash()),
    "!": () => (thread.folder === "spam" ? false : void act("spam", "Reported as spam", "advance")),
    s: () => void act(thread.starred ? "unstar" : "star", thread.starred ? "Unstarred" : "Starred", false),
    U: () => void act("unread", "Marked as unread", "list"),
    I: () => void act("read", "Marked as read", false),
    r: () => (last ? void startReply("reply", last.id) : false),
    a: () => (last ? void startReply(canReplyAll ? "reply_all" : "reply", last.id) : false),
    f: () => (last ? void startReply("forward", last.id) : false),
    l: () => setLabelsOpen(true),
    u: () => void toList(),
    n: () => (shared ? setNoting(true) : false),
    A: () => (shared ? void assign(thread.assignee?.id === user.id ? null : user.id) : false),
    C: () => (shared && thread.status ? void toggleStatus() : false),
  })

  const timeline: TimelineItem[] = [
    ...sent.map((m): TimelineItem => ({ kind: "message", date: m.date, message: m })),
    ...notes.map((n): TimelineItem => ({ kind: "note", date: n.date, note: n })),
  ].sort((a, b) => a.date - b.date)

  const searchLabel = (name: string) =>
    navigate({ to: "/mail/$mailboxId/$view", params: { mailboxId, view }, search: { q: searchToken("label", name) } })

  const presence = presenceSentence(people)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="shrink-0 border-b pt-safe">
        <div className="flex h-12 items-center gap-1 px-2 max-md:h-14">
            <BackToList mailboxId={mailboxId} view={view} q={q} />
          {isMobile && people.length > 0 && <PresenceStack people={people} />}
          {thread.folder === "inbox" ? (
            <ToolbarButton
              label="Archive"
              shortcut={["e"]}
              icon={ArchiveIcon}
              onClick={() => act("archive", "Archived", "advance")}
            />
          ) : (
            <ToolbarButton
              label={thread.folder === "spam" ? "Not spam" : "Move to inbox"}
              icon={InboxIcon}
              onClick={() => act(thread.folder === "spam" ? "not_spam" : "inbox", "Moved to inbox", "advance")}
            />
          )}
          {inTrashOrSpam ? (
            <ToolbarButton label="Delete forever" icon={Delete02Icon} onClick={deleteForever} />
          ) : (
            <>
              <ToolbarButton
                label={sent.length === 0 ? "Discard draft" : "Move to trash"}
                shortcut={["#"]}
                icon={Delete02Icon}
                onClick={trash}
              />
              <ToolbarButton
                label="Report spam"
                shortcut={["!"]}
                icon={SpamIcon}
                className="max-md:hidden"
                onClick={() => act("spam", "Reported as spam", "advance")}
              />
            </>
          )}
          <ToolbarButton
            label="Mark as unread"
            shortcut={["Shift", "U"]}
            icon={Mail01Icon}
            onClick={() => act("unread", "Marked as unread", "list")}
          />
          <ToolbarButton
            label={thread.starred ? "Unstar" : "Star"}
            shortcut={["s"]}
            icon={StarIcon}
            active={thread.starred}
            className="max-md:hidden"
            onClick={() => act(thread.starred ? "unstar" : "star", thread.starred ? "Unstarred" : "Starred", false)}
          />
          <LabelPicker
            mailboxId={mailboxId}
            labels={mailbox?.labels ?? []}
            applied={Object.fromEntries(thread.labels.map((l) => [l.id, 1]))}
            total={1}
            onChange={changeLabels}
            open={labelsOpen}
            onOpenChange={setLabelsOpen}
            trigger={<ToolbarButton label="Label" shortcut={["l"]} icon={Tag01Icon} className="max-md:hidden" />}
          />
          <DropdownMenu>
            <DropdownMenuTrigger
              render={<Button variant="ghost" size="icon-sm" aria-label="More actions" className="md:hidden" />}
            >
              <HugeiconsIcon icon={MoreVerticalIcon} strokeWidth={2} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => act(thread.starred ? "unstar" : "star", thread.starred ? "Unstarred" : "Starred", false)}
              >
                <HugeiconsIcon icon={StarIcon} strokeWidth={2} className={cn(thread.starred && "fill-current text-amber-500")} />
                {thread.starred ? "Remove star" : "Add star"}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setLabelsOpen(true)}>
                <HugeiconsIcon icon={Tag01Icon} strokeWidth={2} />
                Label
              </DropdownMenuItem>
              {shared && (
                <>
                  <DropdownMenuItem onClick={() => setAssignOpen(true)}>
                    <HugeiconsIcon icon={UserAdd01Icon} strokeWidth={2} />
                    Assign
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setNoting(true)}>
                    <HugeiconsIcon icon={StickyNote01Icon} strokeWidth={2} />
                    Add internal note
                  </DropdownMenuItem>
                </>
              )}
              {thread.status && (
                <DropdownMenuItem onClick={toggleStatus}>
                  <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={2} />
                  {thread.status === "closed" ? "Reopen" : "Close conversation"}
                </DropdownMenuItem>
              )}
              {!inTrashOrSpam && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="destructive" onClick={() => act("spam", "Reported as spam", "advance")}>
                    <HugeiconsIcon icon={SpamIcon} strokeWidth={2} />
                    Report spam
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="ml-auto flex items-center gap-1 max-md:contents">
            {!isMobile && people.length > 0 && <PresenceStack people={people} />}
            {shared && mailbox && (
              <AssignMenu
                members={mailbox.members}
                meId={user.id}
                assigneeId={thread.assignee?.id ?? null}
                onAssign={assign}
                open={assignOpen}
                onOpenChange={setAssignOpen}
                trigger={
                  <Button variant="ghost" size="sm" className="max-w-40 max-md:hidden" aria-label="Assign conversation">
                    {thread.assignee ? (
                      <>
                        <Avatar className="size-5">
                          <AvatarFallback className="text-[0.5rem]">{initials(thread.assignee.name)}</AvatarFallback>
                        </Avatar>
                        <span className="truncate">
                          {thread.assignee.id === user.id ? "You" : thread.assignee.name}
                        </span>
                      </>
                    ) : (
                      <>
                        <HugeiconsIcon icon={UserAdd01Icon} strokeWidth={2} data-icon="inline-start" />
                        Assign
                      </>
                    )}
                  </Button>
                }
              />
            )}
            {thread.status && (
              <Button variant="outline" size="sm" className="max-md:hidden" onClick={toggleStatus}>
                <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={2} data-icon="inline-start" />
                {thread.status === "closed" ? "Reopen" : "Close"}
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        <div className="mx-auto flex max-w-4xl flex-col gap-3 px-4 py-5">
          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg leading-tight font-medium max-md:text-xl max-md:leading-snug max-md:font-semibold">
                {thread.subject || "(no subject)"}
              </h1>
              {thread.status === "closed" && <Badge variant="outline">Closed</Badge>}
              {thread.folder === "spam" && <Badge variant="destructive">Spam</Badge>}
            </div>
            {thread.assignee && (
              <button
                type="button"
                onClick={() => setAssignOpen(true)}
                className="flex items-center gap-2 self-start text-sm text-muted-foreground active:opacity-60 md:hidden"
              >
                <Avatar className="size-5">
                  <AvatarFallback className="text-[0.5rem]">{initials(thread.assignee.name)}</AvatarFallback>
                </Avatar>
                Assigned to {thread.assignee.id === user.id ? "you" : thread.assignee.name}
              </button>
            )}
            {thread.labels.length > 0 && (
              <div className="flex flex-wrap gap-1">
                {thread.labels.map((l) => (
                  <LabelChip key={l.id} label={l} onClick={() => void searchLabel(l.name)} />
                ))}
              </div>
            )}
          </div>

          <ol className="flex flex-col gap-2 max-md:-mx-4 max-md:gap-0">
            {timeline.map((item) =>
              item.kind === "note" ? (
                <NoteCard key={item.note.id} note={item.note} />
              ) : (
                <MessageCard
                  key={item.message.id}
                  message={item.message}
                  onReply={(mode) => startReply(mode, item.message.id)}
                  open={expanded.has(item.message.id)}
                  onToggle={() =>
                    setExpanded((s) => {
                      const next = new Set(s)
                      if (next.has(item.message.id)) next.delete(item.message.id)
                      else next.add(item.message.id)
                      return next
                    })
                  }
                />
              ),
            )}
          </ol>

          {othersReplying.length > 0 && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
            >
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-amber-500 opacity-75" />
                <span className="relative inline-flex size-2 rounded-full bg-amber-500" />
              </span>
              {presence}. {draft ? "Check with them before you send." : "You may want to wait before replying."}
            </div>
          )}

          {inComposer && !draft && (
            <p className="text-sm text-muted-foreground">You're writing this draft in the message window.</p>
          )}

          {noting && <NoteComposer threadId={thread.id} onDone={() => setNoting(false)} />}

          {draft ? (
            <>
              {arrivedWhileWriting.length > 0 && (
                <Alert>
                  <HugeiconsIcon icon={SpamIcon} strokeWidth={2} />
                  <AlertTitle>
                    {arrivedWhileWriting.length === 1
                      ? `New message from ${displayName(arrivedWhileWriting[0].from)}`
                      : `${arrivedWhileWriting.length} new messages`}{" "}
                    since you started writing
                  </AlertTitle>
                  <AlertDescription className="flex flex-wrap items-center gap-x-2">
                    Read it before you send so you don't repeat or contradict it.
                    <Button
                      variant="link"
                      size="sm"
                      className="h-auto p-0 max-md:h-auto"
                      onClick={() => {
                        const id = arrivedWhileWriting[0].id
                        setExpanded((s) => new Set([...s, ...arrivedWhileWriting.map((m) => m.id)]))
                        setBaseline(sent.length)
                        requestAnimationFrame(() =>
                          document
                            .getElementById(`message-${id}`)
                            ?.scrollIntoView({ behavior: "smooth", block: "start" }),
                        )
                      }}
                    >
                      Show {arrivedWhileWriting.length === 1 ? "it" : "them"}
                    </Button>
                  </AlertDescription>
                </Alert>
              )}
              <div className={cn(isMobile && MOBILE_COMPOSER)}>
                <Composer
                  key={draft.id}
                  draft={draft}
                  variant={isMobile ? "screen" : "inline"}
                  title={draft.mode === "forward" ? "Forward" : draft.mode === "new" ? "New message" : "Reply"}
                  handle={composer}
                  onDismiss={putDraftAside}
                  onClose={closeComposer}
                  onUndone={async (r) => {
                    setDraft(await getDraft({ data: { draftId: r.draftId } }))
                    void router.invalidate()
                  }}
                />
              </div>
            </>
          ) : (
            last && (
              <div className="flex flex-wrap gap-2 max-md:hidden">
                <Button variant="outline" disabled={opening} onClick={() => startReply("reply", last.id)}>
                  {opening ? <Spinner data-icon="inline-start" /> : <HugeiconsIcon icon={ReplyIcon} strokeWidth={2} data-icon="inline-start" />}
                  Reply
                </Button>
                {canReplyAll && (
                  <Button variant="outline" disabled={opening} onClick={() => startReply("reply_all", last.id)}>
                    <HugeiconsIcon icon={ReplyAllIcon} strokeWidth={2} data-icon="inline-start" />
                    Reply all
                  </Button>
                )}
                <Button variant="outline" disabled={opening} onClick={() => startReply("forward", last.id)}>
                  <HugeiconsIcon icon={ForwardMailIcon} strokeWidth={2} data-icon="inline-start" />
                  Forward
                </Button>
                {shared && !noting && (
                  <Button variant="ghost" onClick={() => setNoting(true)}>
                    <HugeiconsIcon icon={StickyNote01Icon} strokeWidth={2} data-icon="inline-start" />
                    Add note
                  </Button>
                )}
              </div>
            )
          )}
        </div>
      </div>

      {last && (
        <div className="shrink-0 border-t bg-background pb-safe md:hidden">
          <div className="flex gap-2 px-3 py-2.5">
            {existingDraftId ? (
              <Button className="flex-1" disabled={opening} onClick={continueDraft}>
                {opening ? <Spinner data-icon="inline-start" /> : <HugeiconsIcon icon={PencilEdit02Icon} strokeWidth={2} data-icon="inline-start" />}
                Continue draft
              </Button>
            ) : (
              <>
                <ReplyButton icon={ReplyIcon} disabled={opening} onClick={() => startReply("reply", last.id)}>
                  Reply
                </ReplyButton>
                {canReplyAll && (
                  <ReplyButton
                    icon={ReplyAllIcon}
                    disabled={opening}
                    onClick={() => startReply("reply_all", last.id)}
                  >
                    Reply all
                  </ReplyButton>
                )}
                <ReplyButton
                  icon={ForwardMailIcon}
                  disabled={opening}
                  onClick={() => startReply("forward", last.id)}
                >
                  Forward
                </ReplyButton>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export function BackToList({ mailboxId, view, q }: { mailboxId: string; view: View; q?: string }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label="Back to list"
      className="mr-auto md:hidden"
      render={<Link to="/mail/$mailboxId/$view" params={{ mailboxId, view }} search={{ q }} />}
    >
      <HugeiconsIcon icon={ArrowLeft02Icon} strokeWidth={2} />
    </Button>
  )
}

function ReplyButton({
  icon: Icon,
  children,
  ...props
}: {
  icon: IconData
  children: React.ReactNode
} & Omit<React.ComponentProps<typeof Button>, "children">) {
  return (
    <Button variant="secondary" className="flex-1 px-2 text-[0.9375rem]" {...props}>
      <HugeiconsIcon icon={Icon} strokeWidth={2} data-icon="inline-start" />
      {children}
    </Button>
  )
}

function PresenceStack({ people }: { people: ReturnType<typeof useThreadPresence> }) {
  const sentence = presenceSentence(people)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span className="mr-1 flex items-center -space-x-1.5" aria-label={sentence ?? undefined} tabIndex={0} />
        }
      >
        {people.slice(0, 3).map((p) => (
          <Avatar
            key={p.userId}
            className={cn("size-6 ring-2 ring-background", p.state === "replying" && "ring-amber-500")}
          >
            <AvatarFallback className="text-[0.5625rem]">{initials(p.name)}</AvatarFallback>
          </Avatar>
        ))}
        {people.length > 3 && <span className="pl-2 text-xs text-muted-foreground">+{people.length - 3}</span>}
      </TooltipTrigger>
      <TooltipContent>{sentence}</TooltipContent>
    </Tooltip>
  )
}

export function ShortcutHint({ keys }: { keys: string[] }) {
  return (
    <KbdGroup>
      {keys.map((k) => (
        <Kbd key={k}>{k}</Kbd>
      ))}
    </KbdGroup>
  )
}

function ToolbarButton({
  label,
  icon: Icon,
  onClick,
  active,
  shortcut,
  ...rest
}: {
  label: string
  icon: IconData
  onClick?: () => void
  active?: boolean
  shortcut?: string[]
} & Omit<React.ComponentProps<typeof Button>, "onClick">) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} {...rest} />}>
        <HugeiconsIcon icon={Icon} strokeWidth={2} className={cn(active && "fill-current text-amber-500")} />
      </TooltipTrigger>
      <TooltipContent className="flex items-center gap-2">
        {label}
        {shortcut && <ShortcutHint keys={shortcut} />}
      </TooltipContent>
    </Tooltip>
  )
}

function recipientsLine(m: MessageView) {
  const to = m.to.map(displayName).join(", ")
  const cc = m.cc.map(displayName).join(", ")
  return `to ${to || "undisclosed recipients"}${cc ? `, cc ${cc}` : ""}`
}

function MessageCard({
  message: m,
  open,
  onToggle,
  onReply,
}: {
  message: MessageView
  open: boolean
  onToggle: () => void
  onReply: (mode: "reply" | "reply_all" | "forward") => void
}) {
  const [showImages, setShowImages] = useState(false)
  const suspicious = m.direction === "in" && m.auth.dmarc === "fail"

  return (
    <li
      id={`message-${m.id}`}
      className="scroll-mt-4 rounded-2xl border bg-card max-md:rounded-none max-md:border-x-0 max-md:border-t-0 max-md:bg-transparent max-md:last:border-b-0"
    >
      <div className="flex items-start gap-1 pr-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start gap-3 rounded-2xl p-3 text-left outline-none max-md:px-4 max-md:py-3.5 max-md:active:opacity-60 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="size-8 max-md:size-10">
            <AvatarFallback>{initials(displayName(m.from))}</AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-baseline gap-2">
              <span className="truncate text-sm font-medium max-md:text-base">{displayName(m.from)}</span>
              {open && m.from.name && (
                <span className="truncate text-xs max-md:hidden text-muted-foreground">&lt;{m.from.address}&gt;</span>
              )}
              <span
                suppressHydrationWarning
                className="ml-auto shrink-0 text-xs text-muted-foreground"
                title={formatFullDate(m.date)}
              >
                <span suppressHydrationWarning className={cn(open && "max-md:hidden")}>
                  {open ? formatFullDate(m.date) : formatListDate(m.date)}
                </span>
                {open && <span suppressHydrationWarning className="md:hidden">{formatListDate(m.date)}</span>}
              </span>
            </span>
            <span className="truncate text-xs text-muted-foreground max-md:text-sm">
              {open ? recipientsLine(m) : m.snippet}
            </span>
          </span>
          {m.direction === "out" && m.deliveryStatus && <DeliveryBadge status={m.deliveryStatus} />}
        </button>
        {open && (
          <div className="flex shrink-0 items-center pt-2.5 max-md:hidden">
            <ToolbarButton label="Reply" icon={ReplyIcon} onClick={() => onReply("reply")} />
            <ToolbarButton label="Forward" icon={ForwardMailIcon} onClick={() => onReply("forward")} />
          </div>
        )}
      </div>

      {open && (
        <div className="flex flex-col gap-3 px-3 pb-3 max-md:px-4 max-md:pb-5">
          {/* The full date and address don't fit next to the name on a phone. */}
          <p suppressHydrationWarning className="-mt-1 text-xs text-muted-foreground md:hidden">
            {m.from.address} · {formatFullDate(m.date)}
          </p>
          {suspicious && (
            <Alert variant="destructive">
              <HugeiconsIcon icon={SecurityWarningIcon} strokeWidth={2} />
              <AlertTitle>This sender could not be verified</AlertTitle>
              <AlertDescription>
                The message failed DMARC checks, so it may not really be from {m.from.address}. Be careful with links
                and attachments.
              </AlertDescription>
            </Alert>
          )}
          {m.deliveryDetail && (m.deliveryStatus === "bounced" || m.deliveryStatus === "failed") && (
            <Alert variant="destructive">
              <AlertTitle>Delivery failed</AlertTitle>
              <AlertDescription>{m.deliveryDetail}</AlertDescription>
            </Alert>
          )}
          {m.html ? (
            <>
              {m.hasRemoteImages && !showImages && (
                <div className="flex items-center gap-2 rounded-xl bg-muted px-3 py-1.5 text-xs text-muted-foreground">
                  <HugeiconsIcon icon={Image01Icon} strokeWidth={2} className="size-3.5" />
                  Remote images are hidden to protect your privacy.
                  <Button
                    variant="link"
                    size="sm"
                    className="ml-auto h-auto p-0 max-md:h-auto"
                    onClick={() => setShowImages(true)}
                  >
                    Show images
                  </Button>
                </div>
              )}
              <EmailFrame html={m.html} allowRemote={showImages} title={`Message from ${displayName(m.from)}`} />
            </>
          ) : (
            <div className="text-sm leading-relaxed whitespace-pre-wrap max-md:text-base [overflow-wrap:anywhere]">
              {m.text ?? ""}
            </div>
          )}
          {m.attachments.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Attachments">
              {m.attachments.map((a) => (
                <li
                  key={a.id}
                  className="flex max-w-72 items-center rounded-xl border text-xs max-md:w-full max-md:max-w-none max-md:text-sm"
                >
                  <a
                    href={`/api/attachments/${a.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-l-xl py-1.5 pr-1 pl-2.5 hover:bg-muted max-md:min-h-12 max-md:pl-3.5 max-md:active:bg-muted"
                  >
                    <HugeiconsIcon icon={Attachment01Icon} strokeWidth={2} className="size-3.5 shrink-0 max-md:size-4.5 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{a.filename}</span>
                    <span className="shrink-0 text-muted-foreground">{formatBytes(a.size)}</span>
                  </a>
                  <a
                    href={`/api/attachments/${a.id}?download`}
                    aria-label={`Download ${a.filename}`}
                    className="flex self-stretch items-center rounded-r-xl px-2 text-muted-foreground max-md:px-4 max-md:active:bg-muted hover:bg-muted hover:text-foreground"
                  >
                    <HugeiconsIcon icon={Download01Icon} strokeWidth={2} className="size-3.5 max-md:size-5" />
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </li>
  )
}

function DeliveryBadge({ status }: { status: string }) {
  const failed = ["bounced", "failed", "rejected", "complained"].includes(status)
  const label =
    status === "delivered"
      ? "Delivered"
      : status === "deferred"
        ? "Delayed"
        : status === "queued"
          ? "Sending"
          : failed
            ? "Not delivered"
            : "Sent"
  return (
    <Badge variant={failed ? "destructive" : "outline"} className="shrink-0">
      {label}
    </Badge>
  )
}
