import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { Cancel01Icon, Delete02Icon, PlusSignIcon, UserGroupIcon, UserIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Controller, useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { PageHeader, errorText } from "@/components/admin/page-header"
import { SignatureEditor } from "@/components/compose/signature-editor"
import { localPartField, nameField } from "@/lib/form-schemas"
import {
  addAlias,
  createMailboxAdmin,
  deleteMailbox,
  listMailboxesAdmin,
  removeAlias,
  removeMember,
  setCatchAll,
  setMember,
  updateMailbox,
} from "@/server/fns/admin"

export const Route = createFileRoute("/admin/mailboxes")({
  loader: () => listMailboxesAdmin(),
  component: MailboxesPage,
})

type Data = Awaited<ReturnType<typeof listMailboxesAdmin>>
type Mailbox = Data["mailboxes"][number]

function MailboxesPage() {
  const data = Route.useLoaderData()
  const [creating, setCreating] = useState(false)
  const [managingId, setManagingId] = useState<string | null>(null)
  const managing = data.mailboxes.find((m) => m.id === managingId) ?? null

  return (
    <>
      <PageHeader
        title="Mailboxes"
        description="Personal mailboxes belong to one person. Shared inboxes are read and answered by a team."
        action={
          <Button
            onClick={() => setCreating(true)}
            disabled={data.domains.length === 0}
          >
            <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} data-icon="inline-start" />
            New mailbox
          </Button>
        }
      />
      <ul className="flex flex-col divide-y rounded-2xl border">
        {data.mailboxes.map((m) => {
          const Icon = m.type === "shared" ? UserGroupIcon : UserIcon
          return (
            <li key={m.id} className="flex items-center gap-3 px-4 py-3">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted">
                <HugeiconsIcon icon={Icon} strokeWidth={2} className="size-4" />
              </span>
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">
                  {m.displayName}{" "}
                  <span className="truncate font-normal text-muted-foreground max-md:block">
                    {m.address}
                  </span>
                </span>
                <span className="truncate text-xs text-muted-foreground">
                  {m.members.length === 0
                    ? "No members"
                    : m.members.map((x) => x.name).join(", ")}
                  {m.aliases.length > 0 &&
                    ` · also ${m.aliases.map((a) => a.address).join(", ")}`}
                </span>
              </div>
              <div className="hidden gap-1 sm:flex">
                <Badge variant="outline">
                  {m.type === "shared" ? "Shared" : "Personal"}
                </Badge>
                {m.isCatchAll && <Badge variant="secondary">Catch-all</Badge>}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setManagingId(m.id)}
              >
                Manage
              </Button>
            </li>
          )
        })}
        {data.mailboxes.length === 0 && (
          <li className="px-4 py-6 text-sm text-muted-foreground">
            No mailboxes yet.
          </li>
        )}
      </ul>

      <CreateMailboxDialog
        open={creating}
        onOpenChange={setCreating}
        data={data}
      />
      {managing && (
        <ManageMailboxDialog
          key={managing.id}
          mailbox={managing}
          data={data}
          onClose={() => setManagingId(null)}
        />
      )}
    </>
  )
}

const createSchema = z.object({
  type: z.enum(["personal", "shared"]),
  localPart: localPartField,
  domainId: z.string().min(1, "Add a domain first."),
  displayName: nameField,
  memberIds: z.array(z.string()),
})

function CreateMailboxDialog({
  open,
  onOpenChange,
  data,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  data: Data
}) {
  const router = useRouter()
  const form = useForm<z.infer<typeof createSchema>>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      type: "shared",
      localPart: "",
      domainId: data.domains[0]?.id ?? "",
      displayName: "",
      memberIds: [],
    },
  })
  const { errors, isSubmitting } = form.formState
  const type = useWatch({ control: form.control, name: "type" })

  function handleOpenChange(next: boolean) {
    onOpenChange(next)
    if (!next) form.reset()
  }

  async function onSubmit(values: z.infer<typeof createSchema>) {
    try {
      await createMailboxAdmin({ data: values })
      toast.success("Mailbox created")
      handleOpenChange(false)
      await router.invalidate()
    } catch (err) {
      form.setError("root", { message: errorText(err) })
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form
          noValidate
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>New mailbox</DialogTitle>
            <DialogDescription>
              Mail to this address starts arriving as soon as it's created.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Controller
              name="type"
              control={form.control}
              render={({ field }) => (
                <FieldSet>
                  <FieldLegend variant="label">Type</FieldLegend>
                  <RadioGroup
                    value={field.value}
                    onValueChange={field.onChange}
                    className="grid-cols-2"
                  >
                    <FieldLabel className="flex items-center gap-2 font-normal">
                      <RadioGroupItem value="shared" /> Shared inbox
                    </FieldLabel>
                    <FieldLabel className="flex items-center gap-2 font-normal">
                      <RadioGroupItem value="personal" /> Personal
                    </FieldLabel>
                  </RadioGroup>
                </FieldSet>
              )}
            />
            <Controller
              name="localPart"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="mb-local">Address</FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      {...field}
                      id="mb-local"
                      placeholder={type === "shared" ? "support" : "alex"}
                      aria-invalid={fieldState.invalid}
                    />
                    <span className="text-sm text-muted-foreground">@</span>
                    <Controller
                      name="domainId"
                      control={form.control}
                      render={({ field: domainField }) => (
                        <DomainSelect
                          domains={data.domains}
                          value={domainField.value}
                          onChange={domainField.onChange}
                        />
                      )}
                    />
                  </div>
                  <FieldError errors={[fieldState.error, errors.domainId]} />
                </Field>
              )}
            />
            <Controller
              name="displayName"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="mb-name">Display name</FieldLabel>
                  <Input
                    {...field}
                    id="mb-name"
                    placeholder={
                      type === "shared" ? "Acme Support" : "Alex Smith"
                    }
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldDescription>
                    Recipients see this as the sender name.
                  </FieldDescription>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="memberIds"
              control={form.control}
              render={({ field }) => (
                <FieldSet>
                  <FieldLegend variant="label">Who can use it</FieldLegend>
                  <div className="flex max-h-48 flex-col gap-2 overflow-y-auto">
                    {data.users.map((u) => (
                      <FieldLabel
                        key={u.id}
                        className="flex items-center gap-2 font-normal"
                      >
                        <Checkbox
                          checked={field.value.includes(u.id)}
                          onCheckedChange={(v) =>
                            field.onChange(
                              v
                                ? [...field.value, u.id]
                                : field.value.filter((id) => id !== u.id)
                            )
                          }
                        />
                        {u.name}{" "}
                        <span className="text-muted-foreground">{u.email}</span>
                      </FieldLabel>
                    ))}
                  </div>
                </FieldSet>
              )}
            />
            <FieldError errors={[errors.root]} />
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || data.domains.length === 0}
            >
              {isSubmitting && <Spinner data-icon="inline-start" />}
              Create mailbox
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DomainSelect({
  domains,
  value,
  onChange,
}: {
  domains: Data["domains"]
  value: string
  onChange: (id: string) => void
}) {
  if (domains.length <= 1)
    return <span className="text-sm">{domains[0]?.name}</span>
  return (
    <Select
      value={value}
      onValueChange={(v) => onChange(v as string)}
      items={domains.map((d) => ({ value: d.id, label: d.name }))}
    >
      <SelectTrigger aria-label="Domain" className="min-w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {domains.map((d) => (
          <SelectItem key={d.id} value={d.id}>
            {d.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function ManageMailboxDialog({
  mailbox: m,
  data,
  onClose,
}: {
  mailbox: Mailbox
  data: Data
  onClose: () => void
}) {
  const router = useRouter()
  const domainName = m.address.split("@")[1]
  const nonMembers = data.users.filter(
    (u) => !m.members.some((x) => x.userId === u.id)
  )

  async function run(fn: () => Promise<unknown>, done?: string) {
    try {
      await fn()
      if (done) toast.success(done)
      await router.invalidate()
      return true
    } catch (err) {
      toast.error(errorText(err))
      return false
    }
  }

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{m.displayName}</DialogTitle>
          <DialogDescription>{m.address}</DialogDescription>
        </DialogHeader>

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Display name</h3>
          <DisplayNameForm mailbox={m} run={run} />
        </section>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Members</h3>
          <ul className="flex flex-col divide-y rounded-xl border">
            {m.members.map((x) => (
              <li
                key={x.userId}
                className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{x.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {x.email}
                  </span>
                </span>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  Can send
                  <Switch
                    checked={x.canSend}
                    aria-label={`${x.name} can send`}
                    onCheckedChange={(v) =>
                      run(() =>
                        setMember({
                          data: {
                            mailboxId: m.id,
                            userId: x.userId,
                            role: x.role as "owner" | "member",
                            canSend: Boolean(v),
                          },
                        })
                      )
                    }
                  />
                </label>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${x.name}`}
                  onClick={() =>
                    run(
                      () =>
                        removeMember({
                          data: { mailboxId: m.id, userId: x.userId },
                        }),
                      `${x.name} removed`
                    )
                  }
                >
                  <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                </Button>
              </li>
            ))}
            {m.members.length === 0 && (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                Nobody can read this mailbox yet.
              </li>
            )}
          </ul>
          {nonMembers.length > 0 && (
            <AddMemberForm mailboxId={m.id} users={nonMembers} run={run} />
          )}
        </section>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Other addresses</h3>
          <p className="text-xs text-muted-foreground">
            Aliases deliver to this mailbox too, like sales@ into a shared
            inbox.
          </p>
          {m.aliases.length > 0 && (
            <ul className="flex flex-wrap gap-1.5">
              {m.aliases.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center gap-1 rounded-xl border py-0.5 pr-0.5 pl-2 text-xs"
                >
                  {a.address}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    aria-label={`Remove ${a.address}`}
                    onClick={() =>
                      run(
                        () => removeAlias({ data: { aliasId: a.id } }),
                        "Alias removed"
                      )
                    }
                  >
                    <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <AliasForm mailboxId={m.id} domainName={domainName} run={run} />
          <label className="mt-1 flex items-center justify-between gap-3 text-sm">
            <span>
              Catch-all
              <span className="block text-xs text-muted-foreground">
                Receive mail sent to any unknown address @{domainName}.
              </span>
            </span>
            <Switch
              checked={m.isCatchAll}
              aria-label="Catch-all"
              onCheckedChange={(v) =>
                run(
                  () =>
                    setCatchAll({
                      data: {
                        domainId: m.domainId,
                        mailboxId: v ? m.id : null,
                      },
                    }),
                  v ? "Catch-all on" : "Catch-all off"
                )
              }
            />
          </label>
        </section>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Signature</h3>
          <SignatureEditor
            initial={m.signatureHtml}
            onSave={async (html) => {
              await run(
                () =>
                  updateMailbox({
                    data: { mailboxId: m.id, signatureHtml: html },
                  }),
                "Signature saved"
              )
            }}
          />
        </section>

        <Separator />

        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-destructive">
            Delete mailbox
          </h3>
          <p className="text-xs text-muted-foreground">
            Deletes every conversation in it. Mail to {m.address} will bounce
            afterwards. Type the address to confirm.
          </p>
          <DeleteForm mailbox={m} run={run} onDeleted={onClose} />
        </section>

        <DialogFooter>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type Run = (fn: () => Promise<unknown>, done?: string) => Promise<boolean>

const displayNameSchema = z.object({ displayName: nameField })

function DisplayNameForm({ mailbox, run }: { mailbox: Mailbox; run: Run }) {
  const form = useForm<z.infer<typeof displayNameSchema>>({
    resolver: zodResolver(displayNameSchema),
    defaultValues: { displayName: mailbox.displayName },
  })
  const { isDirty, isSubmitting } = form.formState

  async function onSubmit(values: z.infer<typeof displayNameSchema>) {
    const ok = await run(
      () => updateMailbox({ data: { mailboxId: mailbox.id, ...values } }),
      "Name saved"
    )
    if (ok) form.reset(values)
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
      <Controller
        name="displayName"
        control={form.control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="manage-name" className="sr-only">
              Display name
            </FieldLabel>
            <div className="flex gap-2">
              <Input
                {...field}
                id="manage-name"
                aria-invalid={fieldState.invalid}
              />
              <Button
                type="submit"
                variant="outline"
                disabled={isSubmitting || !isDirty}
              >
                Save
              </Button>
            </div>
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
    </form>
  )
}

const addMemberSchema = z.object({ userId: z.string().nullable() })

function AddMemberForm({
  mailboxId,
  users,
  run,
}: {
  mailboxId: string
  users: Data["users"]
  run: Run
}) {
  const form = useForm<z.infer<typeof addMemberSchema>>({
    resolver: zodResolver(addMemberSchema),
    defaultValues: { userId: null },
  })
  const { isDirty, isSubmitting } = form.formState

  async function onSubmit({ userId }: z.infer<typeof addMemberSchema>) {
    if (!userId) return
    const ok = await run(
      () =>
        setMember({
          data: { mailboxId, userId, role: "member", canSend: true },
        }),
      "Member added"
    )
    if (ok) form.reset()
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
      <Controller
        name="userId"
        control={form.control}
        render={({ field }) => (
          <Field orientation="horizontal">
            <Select
              value={field.value}
              onValueChange={(v) => field.onChange(v ?? null)}
              placeholder="Add a member…"
              items={users.map((u) => ({
                value: u.id,
                label: `${u.name} (${u.email})`,
              }))}
            >
              <SelectTrigger aria-label="Add a member" className="flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {users.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name} ({u.email})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="submit"
              variant="outline"
              disabled={isSubmitting || !isDirty}
            >
              Add
            </Button>
          </Field>
        )}
      />
    </form>
  )
}

const aliasSchema = z.object({ localPart: localPartField })

function AliasForm({
  mailboxId,
  domainName,
  run,
}: {
  mailboxId: string
  domainName?: string
  run: Run
}) {
  const form = useForm<z.infer<typeof aliasSchema>>({
    resolver: zodResolver(aliasSchema),
    defaultValues: { localPart: "" },
  })
  const { isDirty, isSubmitting } = form.formState

  async function onSubmit({ localPart }: z.infer<typeof aliasSchema>) {
    const ok = await run(
      () => addAlias({ data: { mailboxId, localPart } }),
      "Alias added"
    )
    if (ok) form.reset()
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
      <Controller
        name="localPart"
        control={form.control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor="new-alias" className="sr-only">
              New alias
            </FieldLabel>
            <div className="flex items-center gap-2">
              <Input
                {...field}
                id="new-alias"
                placeholder="sales"
                aria-invalid={fieldState.invalid}
              />
              <span className="shrink-0 text-sm text-muted-foreground">
                @{domainName}
              </span>
              <Button
                type="submit"
                variant="outline"
                disabled={isSubmitting || !isDirty}
              >
                Add
              </Button>
            </div>
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
    </form>
  )
}

function DeleteForm({
  mailbox,
  run,
  onDeleted,
}: {
  mailbox: Mailbox
  run: Run
  onDeleted: () => void
}) {
  const form = useForm({ defaultValues: { confirmAddress: "" } })
  const confirmAddress = useWatch({
    control: form.control,
    name: "confirmAddress",
  })
  const matches = confirmAddress.trim().toLowerCase() === mailbox.address

  async function onSubmit(values: { confirmAddress: string }) {
    if (!matches) return
    const ok = await run(
      () => deleteMailbox({ data: { mailboxId: mailbox.id, ...values } }),
      "Mailbox deleted"
    )
    if (ok) onDeleted()
  }

  return (
    <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
      <Controller
        name="confirmAddress"
        control={form.control}
        render={({ field }) => (
          <Field>
            <FieldLabel htmlFor="confirm-address" className="sr-only">
              Confirm address
            </FieldLabel>
            <div className="flex gap-2">
              <Input
                {...field}
                id="confirm-address"
                placeholder={mailbox.address}
                autoComplete="off"
              />
              <Button
                type="submit"
                variant="destructive"
                disabled={!matches || form.formState.isSubmitting}
              >
                <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} data-icon="inline-start" />
                Delete
              </Button>
            </div>
          </Field>
        )}
      />
    </form>
  )
}
