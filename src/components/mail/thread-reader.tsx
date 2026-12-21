import { useEffect, useState } from "react"
import { Link, useNavigate, useRouter } from "@tanstack/react-router"
import {
  ArchiveIcon,
  ArrowBendDoubleUpLeftIcon,
  ArrowBendUpLeftIcon,
  ArrowBendUpRightIcon,
  ArrowLeftIcon,
  CheckCircleIcon,
  DownloadSimpleIcon,
  EnvelopeSimpleIcon,
  ImageIcon,
  PaperclipIcon,
  ShieldWarningIcon,
  StarIcon,
  TrashIcon,
  TrayIcon,
  WarningOctagonIcon,
} from "@phosphor-icons/react"
import { cn } from "cn"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { EmailFrame } from "@/components/mail/email-frame"
import { Composer } from "@/components/compose/composer"
import { Spinner } from "@/components/ui/spinner"
import { createDraft, getDraft, type DraftView } from "@/server/fns/compose"
import { displayName, formatBytes, formatFullDate, formatListDate, initials } from "@/lib/format"
import { threadAction, type MessageView, type ThreadAction, type View, type getThread } from "@/server/fns/mail"

type ThreadData = Awaited<ReturnType<typeof getThread>>

export function ThreadReader({ data, mailboxId, view }: { data: ThreadData; mailboxId: string; view: View }) {
  const router = useRouter()
  const navigate = useNavigate()
  const { thread, messages } = data
  const sent = messages.filter((m) => !m.isDraft)
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(sent.slice(-1).map((m) => m.id)))
  const [draft, setDraft] = useState<DraftView | null>(null)
  const [opening, setOpening] = useState(false)
  const existingDraftId = data.draftIds[0]

  useEffect(() => {
    if (!existingDraftId || draft) return
    let cancelled = false
    void getDraft({ data: { draftId: existingDraftId } }).then((d) => !cancelled && setDraft(d))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [existingDraftId])

  async function startReply(mode: "reply" | "reply_all" | "forward", sourceMessageId: string) {
    if (draft) {
      toast("Finish or discard the draft you're writing first.")
      return
    }
    setOpening(true)
    try {
      setDraft(await createDraft({ data: { mailboxId: thread.mailboxId, mode, sourceMessageId } }))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setOpening(false)
    }
  }

  const last = sent[sent.length - 1]
  const canReplyAll = last ? last.to.length + last.cc.length > 1 : false

  async function act(action: ThreadAction, label: string, leave: boolean) {
    try {
      await threadAction({ data: { mailboxId, threadIds: [thread.id], action } })
      toast(label)
      if (leave) await navigate({ to: "/mail/$mailboxId/$view", params: { mailboxId, view } })
      await router.invalidate()
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  const inTrashOrSpam = thread.folder === "trash" || thread.folder === "spam"

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-1 border-b px-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Back to list"
          className="md:hidden"
          render={<Link to="/mail/$mailboxId/$view" params={{ mailboxId, view }} />}
        >
          <ArrowLeftIcon />
        </Button>
        {thread.folder === "inbox" ? (
          <ToolbarButton label="Archive" icon={ArchiveIcon} onClick={() => act("archive", "Archived", true)} />
        ) : (
          <ToolbarButton
            label={thread.folder === "spam" ? "Not spam" : "Move to inbox"}
            icon={TrayIcon}
            onClick={() => act(thread.folder === "spam" ? "not_spam" : "inbox", "Moved to inbox", true)}
          />
        )}
        {inTrashOrSpam ? (
          <ToolbarButton
            label="Delete forever"
            icon={TrashIcon}
            onClick={() => act("delete_forever", "Deleted forever", true)}
          />
        ) : (
          <>
            <ToolbarButton label="Move to trash" icon={TrashIcon} onClick={() => act("trash", "Moved to trash", true)} />
            <ToolbarButton label="Report spam" icon={WarningOctagonIcon} onClick={() => act("spam", "Reported as spam", true)} />
          </>
        )}
        <ToolbarButton
          label="Mark as unread"
          icon={EnvelopeSimpleIcon}
          onClick={() => act("unread", "Marked as unread", true)}
        />
        <ToolbarButton
          label={thread.starred ? "Unstar" : "Star"}
          icon={StarIcon}
          active={thread.starred}
          onClick={() => act(thread.starred ? "unstar" : "star", thread.starred ? "Unstarred" : "Starred", false)}
        />
        {thread.status && (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            onClick={() =>
              act(thread.status === "closed" ? "reopen" : "close", thread.status === "closed" ? "Reopened" : "Closed", false)
            }
          >
            <CheckCircleIcon data-icon="inline-start" />
            {thread.status === "closed" ? "Reopen" : "Close"}
          </Button>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex max-w-4xl flex-col gap-3 px-4 py-5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg leading-tight font-medium">{thread.subject || "(no subject)"}</h1>
            {thread.status === "closed" && <Badge variant="outline">Closed</Badge>}
            {thread.assignee && <Badge variant="secondary">Assigned to {thread.assignee.name}</Badge>}
            {thread.folder === "spam" && <Badge variant="destructive">Spam</Badge>}
          </div>

          <ol className="flex flex-col gap-2">
            {sent.map((m) => (
              <MessageCard
                key={m.id}
                message={m}
                onReply={(mode) => startReply(mode, m.id)}
                open={expanded.has(m.id)}
                onToggle={() =>
                  setExpanded((s) => {
                    const next = new Set(s)
                    if (next.has(m.id)) next.delete(m.id)
                    else next.add(m.id)
                    return next
                  })
                }
              />
            ))}
          </ol>

          {draft ? (
            <Composer
              key={draft.id}
              draft={draft}
              variant="inline"
              onClose={() => {
                setDraft(null)
                if (sent.length === 0) void navigate({ to: "/mail/$mailboxId/$view", params: { mailboxId, view } })
                void router.invalidate()
              }}
              onUndone={async (r) => {
                setDraft(await getDraft({ data: { draftId: r.draftId } }))
                void router.invalidate()
              }}
            />
          ) : (
            last && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={opening} onClick={() => startReply("reply", last.id)}>
                  {opening ? <Spinner data-icon="inline-start" /> : <ArrowBendUpLeftIcon data-icon="inline-start" />}
                  Reply
                </Button>
                {canReplyAll && (
                  <Button variant="outline" disabled={opening} onClick={() => startReply("reply_all", last.id)}>
                    <ArrowBendDoubleUpLeftIcon data-icon="inline-start" />
                    Reply all
                  </Button>
                )}
                <Button variant="outline" disabled={opening} onClick={() => startReply("forward", last.id)}>
                  <ArrowBendUpRightIcon data-icon="inline-start" />
                  Forward
                </Button>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  )
}

function ToolbarButton({
  label,
  icon: Icon,
  onClick,
  active,
}: {
  label: string
  icon: typeof ArchiveIcon
  onClick: () => void
  active?: boolean
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} />}>
        <Icon weight={active ? "fill" : "regular"} className={cn(active && "text-amber-500")} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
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
    <li className="rounded-lg border bg-card">
      <div className="flex items-start gap-1 pr-2">
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-start gap-3 rounded-lg p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Avatar className="size-8">
            <AvatarFallback>{initials(displayName(m.from))}</AvatarFallback>
          </Avatar>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-baseline gap-2">
              <span className="truncate text-sm font-medium">{displayName(m.from)}</span>
              {open && m.from.name && <span className="truncate text-xs text-muted-foreground">&lt;{m.from.address}&gt;</span>}
              <span suppressHydrationWarning className="ml-auto shrink-0 text-xs text-muted-foreground" title={formatFullDate(m.date)}>
                {open ? formatFullDate(m.date) : formatListDate(m.date)}
              </span>
            </span>
            <span className="truncate text-xs text-muted-foreground">{open ? recipientsLine(m) : m.snippet}</span>
          </span>
          {m.direction === "out" && m.deliveryStatus && <DeliveryBadge status={m.deliveryStatus} />}
        </button>
        {open && (
          <div className="flex shrink-0 items-center pt-2.5">
            <ToolbarButton label="Reply" icon={ArrowBendUpLeftIcon} onClick={() => onReply("reply")} />
            <ToolbarButton label="Forward" icon={ArrowBendUpRightIcon} onClick={() => onReply("forward")} />
          </div>
        )}
      </div>

      {open && (
        <div className="flex flex-col gap-3 px-3 pb-3">
          {suspicious && (
            <Alert variant="destructive">
              <ShieldWarningIcon />
              <AlertTitle>This sender could not be verified</AlertTitle>
              <AlertDescription>
                The message failed DMARC checks, so it may not really be from {m.from.address}. Be careful with links and attachments.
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
                <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-1.5 text-xs text-muted-foreground">
                  <ImageIcon className="size-3.5" />
                  Remote images are hidden to protect your privacy.
                  <Button variant="link" size="sm" className="ml-auto h-auto p-0" onClick={() => setShowImages(true)}>
                    Show images
                  </Button>
                </div>
              )}
              <EmailFrame html={m.html} allowRemote={showImages} title={`Message from ${displayName(m.from)}`} />
            </>
          ) : (
            <div className="text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text ?? ""}</div>
          )}
          {m.attachments.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label="Attachments">
              {m.attachments.map((a) => (
                <li key={a.id} className="flex max-w-72 items-center rounded-md border text-xs">
                  <a
                    href={`/api/attachments/${a.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-l-md py-1.5 pr-1 pl-2.5 hover:bg-muted"
                  >
                    <PaperclipIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate">{a.filename}</span>
                    <span className="shrink-0 text-muted-foreground">{formatBytes(a.size)}</span>
                  </a>
                  <a
                    href={`/api/attachments/${a.id}?download`}
                    aria-label={`Download ${a.filename}`}
                    className="flex self-stretch items-center rounded-r-md px-2 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <DownloadSimpleIcon className="size-3.5" />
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
    status === "delivered" ? "Delivered" : status === "deferred" ? "Delayed" : status === "queued" ? "Sending" : failed ? "Not delivered" : "Sent"
  return (
    <Badge variant={failed ? "destructive" : "outline"} className="shrink-0">
      {label}
    </Badge>
  )
}
