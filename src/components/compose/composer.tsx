import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react"
import { Attachment01Icon, Cancel01Icon, Delete02Icon, SentIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import { useConfirm } from "@/components/confirm"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { ComposeEditor, EditorToolbar, useComposeEditor } from "@/components/compose/editor"
import { RecipientInput, isValidEmail, type Recipient } from "@/components/compose/recipient-input"
import { formatBytes } from "@/lib/format"
import {
  createDraft,
  deleteDraft,
  removeDraftAttachment,
  saveDraft,
  sendDraft,
  undoSend,
  type DraftView,
} from "@/server/fns/compose"

type Sendable = { id: string; address: string; displayName: string; type: string }
type Attachment = DraftView["attachments"][number] & { uploading?: boolean }

export type ComposerHandle = {
  /** Saves what's left to save. "empty" means there was never anything worth storing. */
  flush: () => Promise<"saved" | "empty" | "error">
}

export type ComposerProps = {
  draft: DraftView
  /** "screen" fills a phone: it brings its own header, with Send in it. */
  variant: "inline" | "floating" | "screen"
  title?: string
  sendable?: Sendable[]
  /** Lets the owner wait for unsaved changes before it closes the composer. */
  handle?: React.RefObject<ComposerHandle | null>
  /** The draft was stored for the first time. */
  onSaved?: (draftId: string) => void
  /** Close and keep the draft. Only "screen" shows a button for it. */
  onDismiss?: () => void
  onClose: () => void
  onUndone: (result: { draftId: string; threadId: string; mailboxId: string }) => void
}

/** Covers the screen, above the keyboard. */
export const MOBILE_COMPOSER =
  "fixed inset-x-0 top-(--viewport-top,0px) bottom-(--keyboard,0px) z-50 bg-background motion-safe:animate-in motion-safe:duration-300 motion-safe:ease-out motion-safe:slide-in-from-bottom-full"

function htmlHasText(html: string) {
  return html.replace(/<[^>]*>|&nbsp;/g, "").trim() !== ""
}

export function Composer({
  draft,
  variant,
  title,
  sendable,
  handle,
  onSaved,
  onDismiss,
  onClose,
  onUndone,
}: ComposerProps) {
  const confirm = useConfirm()
  const screen = variant === "screen"
  const [mailboxId, setMailboxId] = useState(draft.mailboxId)
  const [to, setTo] = useState<Recipient[]>(draft.to)
  const [cc, setCc] = useState<Recipient[]>(draft.cc)
  const [bcc, setBcc] = useState<Recipient[]>(draft.bcc)
  const [showCc, setShowCc] = useState(draft.cc.length > 0 || draft.bcc.length > 0)
  const [subject, setSubject] = useState(draft.subject)
  const [html, setHtml] = useState(draft.html)
  const [attachments, setAttachments] = useState<Attachment[]>(draft.attachments)
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle")
  const [sending, setSending] = useState(false)
  const [dragging, setDragging] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const dirty = useRef(false)
  const latest = useRef({ mailboxId, to, cc, bcc, subject, html })
  latest.current = { mailboxId, to, cc, bcc, subject, html }

  // A new draft is stored on the first edit, so opening the composer and leaving keeps nothing.
  const stored = useRef<Promise<DraftView> | null>(draft.saved ? Promise.resolve(draft) : null)
  const mounted = useRef(false)
  const ensureStored = useCallback(() => {
    stored.current ??= createDraft({
      data: {
        draftId: draft.id,
        mailboxId: draft.mailboxId,
        mode: draft.mode,
        sourceMessageId: draft.sourceMessageId ?? undefined,
      },
    }).then(
      (created) => {
        // Forwarded files are copied into the draft, so they get new ids.
        setAttachments((a) => [...created.attachments, ...a.filter((x) => x.uploading)])
        if (mounted.current) onSaved?.(created.id)
        return created
      },
      (err: unknown) => {
        stored.current = null
        throw err
      },
    )
    return stored.current
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  // Saves run one after another, so an older one can't overwrite a newer one.
  const saving = useRef<Promise<void>>(Promise.resolve())
  const save = useCallback(() => {
    saving.current = saving.current.then(async () => {
      if (!dirty.current) return
      dirty.current = false
      setSaveState("saving")
      try {
        await ensureStored()
        const s = latest.current
        await saveDraft({
          data: {
            draftId: draft.id,
            mailboxId: s.mailboxId,
            to: s.to,
            cc: s.cc,
            bcc: s.bcc,
            subject: s.subject,
            html: s.html,
          },
        })
        setSaveState("saved")
      } catch {
        dirty.current = true
        setSaveState("error")
      }
    })
    return saving.current
  }, [draft.id, ensureStored])

  useEffect(() => {
    dirty.current = true
    const t = setTimeout(() => void save(), 1200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mailboxId, to, cc, bcc, subject, html])

  useEffect(() => {
    dirty.current = false
    mounted.current = true
    return () => {
      mounted.current = false
      void save()
    }
  }, [save])

  useImperativeHandle(
    handle,
    () => ({
      flush: async () => {
        await save()
        if (dirty.current) return "error"
        return stored.current ? "saved" : "empty"
      },
    }),
    [save],
  )

  const editor = useComposeEditor({
    content: draft.html,
    onChange: setHtml,
    onSubmit: () => void send(),
    autofocus: draft.mode !== "new",
  })

  // A reply opens below the conversation, so bring all of it into view, Send button included.
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (variant !== "inline" || !editor) return
    const frame = requestAnimationFrame(() => root.current?.scrollIntoView({ block: "nearest" }))
    return () => cancelAnimationFrame(frame)
  }, [variant, editor])

  async function upload(files: FileList | File[]) {
    for (const file of Array.from(files)) {
      const tempId = `tmp-${crypto.randomUUID()}`
      setAttachments((a) => [
        ...a,
        { id: tempId, filename: file.name, size: file.size, mime: file.type, uploading: true },
      ])
      try {
        await ensureStored()
        const res = await fetch(`/api/drafts/${draft.id}/attachments`, {
          method: "POST",
          headers: {
            "content-type": file.type || "application/octet-stream",
            "x-filename": encodeURIComponent(file.name),
          },
          body: file,
        })
        const body = (await res.json()) as Attachment & { message?: string }
        if (!res.ok) throw new Error(body.message ?? "Upload failed")
        setAttachments((a) => a.map((x) => (x.id === tempId ? body : x)))
      } catch (err) {
        setAttachments((a) => a.filter((x) => x.id !== tempId))
        toast.error(`${file.name}: ${err instanceof Error ? err.message : "Upload failed"}`)
      }
    }
  }

  async function removeAttachment(id: string) {
    try {
      const i = draft.attachments.findIndex((a) => a.id === id)
      const created = await ensureStored()
      const attachmentId = i < 0 ? id : (created.attachments[i]?.id ?? id)
      setAttachments((a) => a.filter((x) => x.id !== attachmentId))
      await removeDraftAttachment({ data: { draftId: draft.id, attachmentId } })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    }
  }

  async function send() {
    if (sending) return
    const s = latest.current
    if (s.to.length + s.cc.length + s.bcc.length === 0) {
      toast.error("Add at least one recipient.")
      return
    }
    const bad = [...s.to, ...s.cc, ...s.bcc].find((r) => !isValidEmail(r.address))
    if (bad) {
      toast.error(`"${bad.address}" isn't a valid email address.`)
      return
    }
    if (attachments.some((a) => a.uploading)) {
      toast.error("Wait for attachments to finish uploading.")
      return
    }
    if (!s.subject.trim() && draft.mode === "new") {
      const ok = await confirm({
        title: "Send without a subject?",
        description: "People are more likely to miss a message with no subject.",
        action: "Send",
        destructive: false,
      })
      if (!ok) return
    }

    setSending(true)
    try {
      dirty.current = true
      await save()
      if (dirty.current) throw new Error("Couldn't save the message. Check your connection and try again.")
      const result = await sendDraft({ data: { draftId: draft.id } })
      onClose()
      toast("Sending…", {
        duration: result.undoSeconds * 1000,
        action: {
          label: "Undo",
          onAction: async () => {
            const undone = await undoSend({ data: { messageId: result.messageId } })
            if (undone.undone) onUndone(undone)
            else toast("Too late, it was already sent.")
          },
        },
      })
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
      setSending(false)
    }
  }

  async function discard() {
    const s = latest.current
    const recipients = s.to.length + s.cc.length + s.bcc.length
    // Nothing is stored until the first edit. After that, a reply still starts with
    // recipients and a subject filled in, so only its text and files count.
    const written =
      (stored.current !== null || dirty.current) &&
      (htmlHasText(s.html) ||
        attachments.length > 0 ||
        (draft.mode === "new" && (recipients > 0 || s.subject.trim() !== "")))
    if (written) {
      const ok = await confirm({
        title: "Discard this draft?",
        description: "What you wrote is deleted. You can't undo this.",
        action: "Discard",
      })
      if (!ok) return
    }
    dirty.current = false
    await saving.current
    if (stored.current) await deleteDraft({ data: { draftId: draft.id } }).catch(() => {})
    dirty.current = false
    onClose()
    if (written) toast("Draft discarded")
  }

  const totalSize = attachments.reduce((n, a) => n + a.size, 0)
  const saved =
    saveState === "saving"
      ? "Saving…"
      : saveState === "saved"
        ? "Draft saved"
        : saveState === "error"
          ? "Not saved"
          : ""
  const status = [saved, totalSize > 0 && formatBytes(totalSize)].filter(Boolean).join(" · ")
  const attachButton = (
    <Button
      variant="ghost"
      size={screen ? "icon" : "icon-sm"}
      aria-label="Attach files"
      onClick={() => fileInput.current?.click()}
    >
      <HugeiconsIcon icon={Attachment01Icon} strokeWidth={2} />
    </Button>
  )

  return (
    <div
      ref={root}
      data-shortcuts="off"
      className={cn(
        "relative flex min-h-0 flex-col",
        variant === "inline"
          ? "scroll-my-4 rounded-2xl border bg-card"
          : screen
            ? "h-full bg-background"
            : "h-full bg-card",
        dragging && "ring-2 ring-primary",
      )}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          setDragging(false)
          void upload(e.dataTransfer.files)
        }
      }}
    >
      {screen && (
        <header className="shrink-0 border-b pt-safe">
          <div className="flex h-14 items-center gap-1 px-2">
            <Button variant="ghost" size="icon" aria-label="Close and save draft" onClick={onDismiss}>
              <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
            </Button>
            <div className="min-w-0 flex-1 px-1 leading-tight">
              <h2 className="truncate text-base font-semibold">{title ?? "New message"}</h2>
              {status && (
                <p className="truncate text-xs text-muted-foreground" aria-live="polite">
                  {status}
                </p>
              )}
            </div>
            {attachButton}
            <Button
              size="icon"
              className="mr-1 ml-1 w-14"
              aria-label="Send"
              onClick={() => void send()}
              disabled={sending}
            >
              {sending ? <Spinner /> : <HugeiconsIcon icon={SentIcon} strokeWidth={2} />}
            </Button>
          </div>
        </header>
      )}

      {/* On phones the fields scroll away with the text, which leaves more room to write. */}
      <div className={screen ? "flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-y-contain" : "contents"}>
        <div className="flex shrink-0 flex-col divide-y border-b px-3 max-md:px-4">
          {draft.mode === "new" && sendable && sendable.length > 1 && (
            <div className="flex items-center gap-2 py-1">
              <span className="w-10 shrink-0 text-xs text-muted-foreground max-md:w-14 max-md:text-sm">From</span>
              <Select
                value={mailboxId}
                onValueChange={(v) => setMailboxId(v as string)}
                items={sendable.map((m) => ({ value: m.id, label: `${m.displayName} <${m.address}>` }))}
              >
                <SelectTrigger
                  aria-label="From"
                  className="h-7 min-w-0 border-none bg-transparent px-0 max-md:px-0 shadow-none dark:bg-transparent"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sendable.map((m) => (
                    <SelectItem key={m.id} value={m.id}>
                      {m.displayName} &lt;{m.address}&gt;
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="flex items-start gap-1 py-0.5">
            <RecipientInput
              label="To"
              value={to}
              onChange={setTo}
              autoFocus={draft.mode === "new" || draft.mode === "forward"}
            />
            {!showCc && (
              <Button
                variant="ghost"
                size="sm"
                className="mt-0.5 text-muted-foreground max-md:mt-1 max-md:px-2"
                onClick={() => setShowCc(true)}
              >
                Cc Bcc
              </Button>
            )}
          </div>
          {showCc && (
            <>
              <div className="py-0.5">
                <RecipientInput label="Cc" value={cc} onChange={setCc} />
              </div>
              <div className="py-0.5">
                <RecipientInput label="Bcc" value={bcc} onChange={setBcc} />
              </div>
            </>
          )}
          {(draft.mode === "new" || draft.mode === "forward") && (
            <div className="flex items-center gap-2 py-0.5">
              <span className="w-10 shrink-0 text-xs text-muted-foreground max-md:w-14 max-md:text-sm">Subject</span>
              <Input
                aria-label="Subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                className="h-8 border-none bg-transparent px-0 max-md:px-0 shadow-none focus-visible:ring-0 dark:bg-transparent"
              />
            </div>
          )}
        </div>

        <ComposeEditor
          editor={editor}
          className={variant === "inline" ? "max-h-[50vh]" : screen ? "flex-[1_0_auto] overflow-visible" : undefined}
        />

        {attachments.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 px-3 pb-2 max-md:px-4 max-md:pb-4">
            {attachments.map((a) => (
              <li
                key={a.id}
                className="flex max-w-60 items-center gap-1.5 rounded-xl border bg-muted/40 py-0.5 pr-0.5 pl-2 text-xs max-md:w-full max-md:max-w-none max-md:gap-2.5 max-md:py-1.5 max-md:pr-1.5 max-md:pl-3.5 max-md:text-sm"
              >
                {a.uploading ? (
                  <Spinner className="size-3" />
                ) : (
                  <HugeiconsIcon icon={Attachment01Icon} strokeWidth={2} className="size-3 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate">{a.filename}</span>
                <span className="text-muted-foreground">{formatBytes(a.size)}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${a.filename}`}
                  disabled={a.uploading}
                  onClick={() => removeAttachment(a.id)}
                >
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div
        className={cn(
          "flex shrink-0 items-center gap-2 border-t px-2 py-1.5",
          screen ? "gap-1 pb-[max(0.375rem,calc(env(safe-area-inset-bottom)-var(--keyboard,0px)))]" : "flex-wrap",
          // Keeps Send reachable while a long reply is scrolled.
          variant === "inline" && "sticky bottom-0 rounded-b-2xl bg-card",
        )}
      >
        {!screen && (
          <Button size="lg" onClick={() => void send()} disabled={sending}>
            {sending ? <Spinner data-icon="inline-start" /> : <HugeiconsIcon icon={SentIcon} strokeWidth={2} data-icon="inline-start" />}
            Send
          </Button>
        )}
        <EditorToolbar
          editor={editor}
          className={screen ? "min-w-0 flex-1" : undefined}
        />
        {!screen && (
          <>
            {attachButton}
            <span className="ml-auto text-xs text-muted-foreground" aria-live="polite">
              {status}
            </span>
          </>
        )}
        <Button variant="ghost" size="icon-sm" aria-label="Discard draft" onClick={discard}>
          <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
        </Button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void upload(e.target.files)
            e.target.value = ""
          }}
        />
      </div>
    </div>
  )
}
