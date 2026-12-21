import { useEffect, useRef, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { MinusIcon, XIcon } from "@phosphor-icons/react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { Composer } from "@/components/compose/composer"
import type { View } from "@/lib/mail-views"
import { createDraft, getDraft, listSendableMailboxes, type DraftView } from "@/server/fns/compose"

type Sendable = Awaited<ReturnType<typeof listSendableMailboxes>>

export function FloatingComposer({ compose, mailboxId, view }: { compose: string; mailboxId: string; view: View }) {
  const navigate = useNavigate()
  const [draft, setDraft] = useState<DraftView | null>(null)
  const [sendable, setSendable] = useState<Sendable>([])
  const [minimized, setMinimized] = useState(false)
  const started = useRef<string | null>(null)

  const setParam = (value: string | undefined) =>
    navigate({
      to: "/mail/$mailboxId/$view",
      params: { mailboxId, view },
      search: (prev: Record<string, unknown>) => ({ ...prev, compose: value }),
      replace: true,
    })

  useEffect(() => {
    if (started.current === compose) return
    started.current = compose
    let cancelled = false
    void listSendableMailboxes().then((rows) => !cancelled && setSendable(rows))
    const load = async () => {
      try {
        if (compose === "new") {
          const created = await createDraft({ data: { mailboxId, mode: "new" } })
          if (cancelled) return
          started.current = created.id
          setDraft(created)
          await setParam(created.id)
        } else if (draft?.id !== compose) {
          const existing = await getDraft({ data: { draftId: compose } })
          if (!cancelled) setDraft(existing)
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : String(err))
        await setParam(undefined)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compose])

  const close = () => void setParam(undefined)

  return (
    <section
      aria-label="New message"
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden border bg-card shadow-2xl",
        "inset-0 md:inset-auto md:right-4 md:bottom-0 md:w-[min(40rem,calc(100vw-2rem))] md:rounded-t-lg",
        minimized ? "md:h-10" : "md:h-[min(36rem,calc(100vh-4rem))]",
      )}
    >
      <header className="flex h-10 shrink-0 items-center gap-1 border-b bg-muted/50 px-3">
        <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium" onClick={() => setMinimized((m) => !m)}>
          New message
        </button>
        <Button variant="ghost" size="icon-sm" aria-label={minimized ? "Expand" : "Minimize"} className="hidden md:inline-flex" onClick={() => setMinimized((m) => !m)}>
          <MinusIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close and save draft" onClick={close}>
          <XIcon />
        </Button>
      </header>
      <div className={cn("min-h-0 flex-1", minimized && "md:hidden")}>
        {draft ? (
          <Composer
            key={draft.id}
            draft={draft}
            variant="floating"
            sendable={sendable}
            onClose={close}
            onUndone={(r) => {
              started.current = null
              void navigate({
                to: "/mail/$mailboxId/$view",
                params: { mailboxId: r.mailboxId, view },
                search: (prev: Record<string, unknown>) => ({ ...prev, compose: r.draftId }),
              })
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        )}
      </div>
    </section>
  )
}
