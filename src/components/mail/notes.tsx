import { useEffect, useRef } from "react"
import { useRouter } from "@tanstack/react-router"
import { zodResolver } from "@hookform/resolvers/zod"
import { Delete02Icon, StickyNote01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Controller, useForm } from "react-hook-form"
import { z } from "zod"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { errorText } from "@/components/admin/page-header"
import { formatFullDate, formatListDate, initials } from "@/lib/format"
import type { NoteView } from "@/server/fns/mail"
import { addNote, deleteNote } from "@/server/fns/team"

const NOTE_MAX = 5000

export function NoteCard({ note }: { note: NoteView }) {
  const router = useRouter()
  const name = note.author?.name ?? "Former teammate"
  return (
    <li className="group/note rounded-2xl border max-md:mx-4 max-md:my-3 border-amber-500/30 bg-amber-500/5 dark:bg-amber-500/10">
      <div className="flex items-start gap-3 p-3">
        <Avatar className="size-8">
          <AvatarFallback className="bg-amber-500/15 text-amber-800 dark:text-amber-200">{initials(name)}</AvatarFallback>
        </Avatar>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate text-sm font-medium">{name}</span>
            <span className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
              <HugeiconsIcon icon={StickyNote01Icon} strokeWidth={2} className="size-3" />
              Internal note
            </span>
            <span
              suppressHydrationWarning
              className="ml-auto shrink-0 text-xs text-muted-foreground"
              title={formatFullDate(note.date)}
            >
              {formatListDate(note.date)}
            </span>
          </div>
          <p className="text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{note.body}</p>
        </div>
        {note.mine && (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Delete note"
                  className="group-hover/note:opacity-100 focus-visible:opacity-100 md:opacity-0"
                  onClick={async () => {
                    try {
                      await deleteNote({ data: { noteId: note.id } })
                      await router.invalidate()
                    } catch (err) {
                      toast.error(errorText(err))
                    }
                  }}
                />
              }
            >
              <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
            </TooltipTrigger>
            <TooltipContent>Delete note</TooltipContent>
          </Tooltip>
        )}
      </div>
    </li>
  )
}

const noteSchema = z.object({
  body: z.string().trim().min(1, "Write something first.").max(NOTE_MAX, `Notes can be up to ${NOTE_MAX} characters.`),
})
type NoteValues = z.infer<typeof noteSchema>

export function NoteComposer({ threadId, onDone }: { threadId: string; onDone: () => void }) {
  const router = useRouter()
  const form = useForm<NoteValues>({ resolver: zodResolver(noteSchema), defaultValues: { body: "" } })
  const { errors, isSubmitting } = form.formState
  const ref = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    ref.current?.focus()
    ref.current?.scrollIntoView({ block: "nearest" })
  }, [])

  async function onSubmit(values: NoteValues) {
    try {
      await addNote({ data: { threadId, body: values.body } })
      form.reset()
      onDone()
      await router.invalidate()
    } catch (err) {
      form.setError("root", { message: errorText(err) })
    }
  }

  return (
    <form
      noValidate
      onSubmit={form.handleSubmit(onSubmit)}
      className="flex flex-col gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-3 dark:bg-amber-500/10"
    >
      <Controller
        name="body"
        control={form.control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="note-body" className="flex items-center gap-1.5">
              <HugeiconsIcon icon={StickyNote01Icon} strokeWidth={2} className="size-3.5 text-amber-700 dark:text-amber-300" />
              Internal note
            </FieldLabel>
            <Textarea
              {...field}
              ref={(el) => {
                field.ref(el)
                ref.current = el
              }}
              id="note-body"
              rows={3}
              placeholder="Share context with your team…"
              aria-invalid={fieldState.invalid}
              className="bg-background"
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                  e.preventDefault()
                  void form.handleSubmit(onSubmit)()
                }
                if (e.key === "Escape") {
                  e.preventDefault()
                  onDone()
                }
              }}
            />
            <FieldDescription>Only people with access to this inbox see notes. They're never emailed.</FieldDescription>
            <FieldError errors={[fieldState.error, errors.root]} />
          </Field>
        )}
      />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={isSubmitting}>
          {isSubmitting && <Spinner data-icon="inline-start" />}
          Add note
        </Button>
      </div>
    </form>
  )
}
