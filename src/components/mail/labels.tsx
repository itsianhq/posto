import { useEffect, useState } from "react"
import { useRouter } from "@tanstack/react-router"
import { zodResolver } from "@hookform/resolvers/zod"
import { PlusSignIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import { Controller, useForm } from "react-hook-form"
import { z } from "zod"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Field, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { errorText } from "@/components/admin/page-header"
import { LABEL_COLORS, labelChipClass, labelDotClass, labelNameField, type LabelInfo } from "@/lib/labels"
import { createLabel, deleteLabel, updateLabel } from "@/server/fns/labels"

export function LabelDot({ color, className }: { color: string; className?: string }) {
  return <span aria-hidden className={cn("size-2 shrink-0 rounded-full", labelDotClass(color), className)} />
}

export function LabelChip({
  label,
  onClick,
  className,
}: {
  label: LabelInfo
  onClick?: () => void
  className?: string
}) {
  const classes = cn(
    "inline-flex h-4 max-w-28 shrink-0 items-center rounded-full px-1.5 text-[0.625rem] max-md:h-5 max-md:px-2 max-md:text-xs leading-none font-medium",
    labelChipClass(label.color),
    className,
  )
  if (!onClick) return <span className={classes}><span className="truncate">{label.name}</span></span>
  return (
    <button
      type="button"
      className={cn(classes, "relative z-10 hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none")}
      onClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        onClick()
      }}
      title={`Show conversations labelled ${label.name}`}
    >
      <span className="truncate">{label.name}</span>
    </button>
  )
}

const labelSchema = z.object({
  name: labelNameField,
  color: z.enum(LABEL_COLORS),
})
type LabelValues = z.infer<typeof labelSchema>

/** Create a label, or rename and recolor one when `label` is given. */
export function LabelDialog({
  open,
  onOpenChange,
  mailboxId,
  label,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mailboxId: string
  label?: LabelInfo | null
  onSaved?: (label: LabelInfo) => void
}) {
  const router = useRouter()
  const defaults = (): LabelValues => ({
    name: label?.name ?? "",
    color: (LABEL_COLORS as readonly string[]).includes(label?.color ?? "")
      ? (label!.color as LabelValues["color"])
      : "blue",
  })
  const form = useForm<LabelValues>({ resolver: zodResolver(labelSchema), defaultValues: defaults() })
  const { errors, isSubmitting } = form.formState

  useEffect(() => {
    if (open) form.reset(defaults())
  }, [open])

  async function onSubmit(values: LabelValues) {
    try {
      if (label) {
        await updateLabel({ data: { labelId: label.id, ...values } })
        onSaved?.({ id: label.id, ...values })
      } else {
        const created = await createLabel({ data: { mailboxId, ...values } })
        onSaved?.(created)
      }
      onOpenChange(false)
      await router.invalidate()
    } catch (err) {
      form.setError("root", { message: errorText(err) })
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form noValidate onSubmit={form.handleSubmit(onSubmit)} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{label ? "Edit label" : "New label"}</DialogTitle>
            <DialogDescription>Everyone with access to this mailbox shares its labels.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Controller
              name="name"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="label-name">Name</FieldLabel>
                  <Input {...field} id="label-name" autoFocus placeholder="Follow up" aria-invalid={fieldState.invalid} />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="color"
              control={form.control}
              render={({ field }) => (
                <FieldSet>
                  <FieldLegend variant="label">Color</FieldLegend>
                  <div role="radiogroup" aria-label="Color" className="flex flex-wrap gap-2">
                    {LABEL_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={field.value === c}
                        aria-label={c}
                        onClick={() => field.onChange(c)}
                        className={cn(
                          "flex size-6 items-center justify-center rounded-full text-white outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                          labelDotClass(c),
                          field.value === c && "ring-2 ring-foreground/60 ring-offset-2 ring-offset-background",
                        )}
                      >
                        {field.value === c && <HugeiconsIcon icon={Tick02Icon} strokeWidth={3} className="size-3" />}
                      </button>
                    ))}
                  </div>
                </FieldSet>
              )}
            />
            <FieldError errors={[errors.root]} />
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {label ? "Save" : "Create label"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DeleteLabelDialog({
  label,
  onOpenChange,
  onDeleted,
}: {
  label: LabelInfo | null
  onOpenChange: (open: boolean) => void
  onDeleted?: () => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  return (
    <AlertDialog open={Boolean(label)} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{label?.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            The label is removed from every conversation in this mailbox. The conversations themselves stay.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              if (!label) return
              setBusy(true)
              try {
                await deleteLabel({ data: { labelId: label.id } })
                onOpenChange(false)
                onDeleted?.()
                await router.invalidate()
              } catch (err) {
                toast.error(errorText(err))
              } finally {
                setBusy(false)
              }
            }}
          >
            Delete label
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/**
 * Checkbox menu for applying labels. `applied` counts how many of the `total` targeted
 * conversations already carry each label; a label counts as checked when all of them do.
 */
export function LabelPicker({
  mailboxId,
  labels,
  applied,
  total,
  onChange,
  open,
  onOpenChange,
  trigger,
}: {
  mailboxId: string
  labels: LabelInfo[]
  applied: Record<string, number>
  total: number
  onChange: (change: { add: string[]; remove: string[] }) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  trigger: React.ReactElement
}) {
  const [creating, setCreating] = useState(false)
  return (
    <>
      <DropdownMenu open={open} onOpenChange={onOpenChange}>
        <DropdownMenuTrigger render={trigger} />
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>Label as</DropdownMenuLabel>
            {labels.map((l) => {
              const all = total > 0 && (applied[l.id] ?? 0) >= total
              return (
                <DropdownMenuCheckboxItem
                  key={l.id}
                  checked={all}
                  closeOnSelect={false}
                  onCheckedChange={() => onChange(all ? { add: [], remove: [l.id] } : { add: [l.id], remove: [] })}
                >
                  <LabelDot color={l.color} />
                  <span className="truncate">{l.name}</span>
                  {!all && (applied[l.id] ?? 0) > 0 && <span className="ml-auto text-muted-foreground">–</span>}
                </DropdownMenuCheckboxItem>
              )
            })}
            {labels.length === 0 && <p className="px-2 py-1.5 text-xs text-muted-foreground">No labels yet.</p>}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => setCreating(true)}>
            <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
            New label
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <LabelDialog
        open={creating}
        onOpenChange={setCreating}
        mailboxId={mailboxId}
        onSaved={(label) => onChange({ add: [label.id], remove: [] })}
      />
    </>
  )
}
