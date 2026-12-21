import { useEffect, useState } from "react"
import { Link, useNavigate, useParams, useRouter } from "@tanstack/react-router"
import {
  ArchiveIcon,
  EnvelopeSimpleIcon,
  EnvelopeSimpleOpenIcon,
  MagnifyingGlassIcon,
  PaperclipIcon,
  StarIcon,
  TrashIcon,
  TrayIcon,
  XIcon,
} from "@phosphor-icons/react"
import { cn } from "cn"
import { Controller, useForm } from "react-hook-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { SidebarTrigger } from "@/components/ui/sidebar"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { VIEW_META } from "@/components/mail/views"
import { formatListDate } from "@/lib/format"
import { listThreads, threadAction, type ThreadAction, type ThreadSummary, type View } from "@/server/fns/mail"

type Page = Awaited<ReturnType<typeof listThreads>>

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
  const [older, setOlder] = useState<ThreadSummary[]>([])
  const [nextBefore, setNextBefore] = useState(initial.nextBefore)
  const [loadingMore, setLoadingMore] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const searchForm = useForm({ defaultValues: { search: q ?? "" } })

  useEffect(() => {
    if (older.length === 0) setNextBefore(initial.nextBefore)
  }, [initial, older.length])

  const seen = new Set(initial.threads.map((t) => t.id))
  const threads = [...initial.threads, ...older.filter((t) => !seen.has(t.id))]
  const allChecked = threads.length > 0 && threads.every((t) => selected.has(t.id))
  const someChecked = selected.size > 0 && !allChecked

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
      await threadAction({ data: { mailboxId, threadIds: ids, action } })
      setSelected(new Set())
      setOlder((o) => (["read", "unread", "star", "unstar"].includes(action) ? o : o.filter((t) => !ids.includes(t.id))))
      await router.invalidate()
      toast(`${ids.length} conversation${ids.length > 1 ? "s" : ""} ${label}`)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  const title = q ? `Search` : VIEW_META[view].label

  return (
    <>
      <div className="flex flex-col gap-2 border-b px-3 py-2">
        <div className="flex h-8 items-center gap-2">
          <SidebarTrigger className="md:hidden" />
          {selected.size > 0 ? (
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
                    icon={TrayIcon}
                  />
                )}
                {view === "trash" || view === "spam" ? (
                  <IconAction label="Delete forever" onClick={() => bulk("delete_forever", "deleted")} icon={TrashIcon} />
                ) : (
                  <IconAction label="Move to trash" onClick={() => bulk("trash", "moved to trash")} icon={TrashIcon} />
                )}
                <IconAction label="Mark as read" onClick={() => bulk("read", "marked read")} icon={EnvelopeSimpleOpenIcon} />
                <IconAction label="Mark as unread" onClick={() => bulk("unread", "marked unread")} icon={EnvelopeSimpleIcon} />
                <IconAction label="Clear selection" onClick={() => setSelected(new Set())} icon={XIcon} />
              </div>
            </>
          ) : (
            <h1 className="text-sm font-medium">{title}</h1>
          )}
        </div>
        <form
          role="search"
          className="relative"
          onSubmit={searchForm.handleSubmit(({ search }) =>
            navigate({
              to: "/mail/$mailboxId/$view",
              params: { mailboxId, view },
              search: { q: search.trim() || undefined },
            }),
          )}
        >
          <Controller
            name="search"
            control={searchForm.control}
            render={({ field }) => (
              <Field>
                <FieldLabel htmlFor="mail-search" className="sr-only">
                  Search mail
                </FieldLabel>
                <Input {...field} id="mail-search" placeholder="Search mail" className="pl-7" />
              </Field>
            )}
          />
          <MagnifyingGlassIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
        </form>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {threads.length === 0 ? (
          <Empty className="h-full">
            <EmptyHeader>
              <EmptyTitle>{q ? "No results" : `${VIEW_META[view].label} is empty`}</EmptyTitle>
              <EmptyDescription>
                {q ? "Try different words." : view === "inbox" ? "New mail will show up here as it arrives." : "Nothing here yet."}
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
                active={params.threadId === t.id}
                checked={selected.has(t.id)}
                onCheck={(v) =>
                  setSelected((s) => {
                    const next = new Set(s)
                    if (v) next.add(t.id)
                    else next.delete(t.id)
                    return next
                  })
                }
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
}: {
  label: string
  icon: typeof ArchiveIcon
  onClick: () => void
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick} />}>
        <Icon />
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
  active,
  checked,
  onCheck,
}: {
  thread: ThreadSummary
  mailboxId: string
  view: View
  q?: string
  active: boolean
  checked: boolean
  onCheck: (v: boolean) => void
}) {
  const senders = t.senders.length ? t.senders.join(", ") : "(no sender)"
  const unread = t.unread && !active
  return (
    <li
      className={cn(
        "group relative flex gap-2 px-3 py-2.5 hover:bg-muted/50",
        active && "bg-muted",
        checked && "bg-primary/5",
      )}
    >
      <Checkbox
        aria-label={`Select ${t.subject || "conversation"}`}
        checked={checked}
        onCheckedChange={(v) => onCheck(Boolean(v))}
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
          <span suppressHydrationWarning className={cn("shrink-0 text-xs", unread ? "font-medium" : "text-muted-foreground")}>
            {formatListDate(t.lastMessageAt)}
          </span>
        </span>
        <span className={cn("truncate text-xs", unread ? "font-medium" : "text-foreground/80")}>
          {t.hasDraft && <span className="mr-1 text-destructive">Draft</span>}
          {t.subject || "(no subject)"}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">{t.snippet}</span>
          {t.hasAttachments && <PaperclipIcon className="size-3 shrink-0 text-muted-foreground" aria-label="Has attachments" />}
          {t.starred && <StarIcon weight="fill" className="size-3 shrink-0 text-amber-500" aria-label="Starred" />}
          {t.status === "closed" && (
            <Badge variant="outline" className="h-4 px-1 text-[0.625rem]">Closed</Badge>
          )}
          {t.assigneeName && (
            <Badge variant="secondary" className="h-4 max-w-24 truncate px-1 text-[0.625rem]">{t.assigneeName}</Badge>
          )}
        </span>
      </Link>
    </li>
  )
}
