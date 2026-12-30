import { useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { Copy01Icon, MoreHorizontalIcon, UserAdd01Icon } from "@hugeicons/core-free-icons"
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
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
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
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { PageHeader, errorText } from "@/components/admin/page-header"
import { formatListDate } from "@/lib/format"
import {
  emailField,
  localPartField,
  newPasswordField,
} from "@/lib/form-schemas"
import {
  createInvite,
  listMailboxesAdmin,
  listUsers,
  revokeInvite,
  setUserPassword,
  updateUser,
} from "@/server/fns/admin"

export const Route = createFileRoute("/admin/users")({
  loader: async () => {
    const [users, mail] = await Promise.all([listUsers(), listMailboxesAdmin()])
    return { ...users, mail }
  },
  component: UsersPage,
})

type Data = Awaited<ReturnType<typeof listUsers>> & {
  mail: Awaited<ReturnType<typeof listMailboxesAdmin>>
}

function UsersPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const [inviting, setInviting] = useState(false)
  const [resetFor, setResetFor] = useState<{ id: string; name: string } | null>(
    null
  )

  async function run(fn: () => Promise<unknown>, done: string) {
    try {
      await fn()
      toast.success(done)
      await router.invalidate()
    } catch (err) {
      toast.error(errorText(err))
    }
  }

  return (
    <>
      <PageHeader
        title="Users"
        description="People who can sign in to Posto, and the mailboxes they can use."
        action={
          <Button onClick={() => setInviting(true)}>
            <HugeiconsIcon icon={UserAdd01Icon} strokeWidth={2} data-icon="inline-start" />
            Invite user
          </Button>
        }
      />

      <div className="rounded-2xl border px-2">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Role</TableHead>
              <TableHead className="hidden md:table-cell">Mailboxes</TableHead>
              <TableHead className="w-10">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.users.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <div className="flex flex-col">
                    <span className="font-medium">
                      {u.name}
                      {u.id === data.meId && (
                        <span className="ml-1 text-muted-foreground">
                          (you)
                        </span>
                      )}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {u.email}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <div className="flex gap-1">
                    <Badge variant={u.role === "admin" ? "default" : "outline"}>
                      {u.role === "admin" ? "Admin" : "Member"}
                    </Badge>
                    {u.banned && <Badge variant="destructive">Disabled</Badge>}
                  </div>
                </TableCell>
                <TableCell className="hidden max-w-80 md:table-cell">
                  <span className="line-clamp-2 text-xs text-muted-foreground">
                    {u.mailboxes.map((m) => m.address).join(", ") || "None"}
                  </span>
                </TableCell>
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Actions for ${u.name}`}
                        />
                      }
                    >
                      <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={2} />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="w-48">
                      <DropdownMenuItem
                        onClick={() =>
                          run(
                            () =>
                              updateUser({
                                data: {
                                  userId: u.id,
                                  role: u.role === "admin" ? "member" : "admin",
                                },
                              }),
                            u.role === "admin"
                              ? `${u.name} is now a member`
                              : `${u.name} is now an admin`
                          )
                        }
                      >
                        {u.role === "admin" ? "Make member" : "Make admin"}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onClick={() => setResetFor({ id: u.id, name: u.name })}
                      >
                        Set new password
                      </DropdownMenuItem>
                      {u.id !== data.meId && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant={u.banned ? "default" : "destructive"}
                            onClick={() =>
                              run(
                                () =>
                                  updateUser({
                                    data: { userId: u.id, banned: !u.banned },
                                  }),
                                u.banned
                                  ? `${u.name} can sign in again`
                                  : `${u.name} is disabled and signed out`
                              )
                            }
                          >
                            {u.banned ? "Enable account" : "Disable account"}
                          </DropdownMenuItem>
                        </>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {data.invites.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-2 text-sm font-medium">Pending invites</h2>
          <div className="rounded-2xl border px-2">
            <Table>
              <TableBody>
                {data.invites.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell className="font-medium max-md:w-full max-md:max-w-0">
                      <span className="block truncate">{i.email}</span>
                      <span
                        className="block truncate text-xs font-normal text-muted-foreground md:hidden"
                        suppressHydrationWarning
                      >
                        {`${i.role === "admin" ? "Admin" : "Member"} · Expires ${formatListDate(i.expiresAt)}`}
                      </span>
                    </TableCell>
                    <TableCell className="max-md:hidden">
                      <Badge variant="outline">
                        {i.role === "admin" ? "Admin" : "Member"}
                      </Badge>
                    </TableCell>
                    <TableCell
                      className="text-xs text-muted-foreground max-md:hidden"
                      suppressHydrationWarning
                    >
                      Expires {formatListDate(i.expiresAt)}
                    </TableCell>
                    <TableCell className="w-24 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          run(
                            () => revokeInvite({ data: { inviteId: i.id } }),
                            "Invite revoked"
                          )
                        }
                      >
                        Revoke
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </section>
      )}

      <InviteDialog
        open={inviting}
        onOpenChange={setInviting}
        mail={data.mail}
        onDone={() => router.invalidate()}
      />
      <ResetPasswordDialog
        target={resetFor}
        onClose={() => setResetFor(null)}
      />
    </>
  )
}

const inviteSchema = z
  .object({
    email: emailField,
    name: z.string().trim().max(80, "Use 80 characters or fewer."),
    role: z.enum(["member", "admin"]),
    personal: z.boolean(),
    localPart: z.string().trim().toLowerCase(),
    domainId: z.string(),
    mailboxIds: z.array(z.string()),
  })
  .superRefine((v, ctx) => {
    if (!v.personal) return
    const parsed = localPartField.safeParse(v.localPart)
    if (!parsed.success) {
      ctx.addIssue({
        code: "custom",
        path: ["localPart"],
        message: parsed.error.issues[0]?.message,
      })
    }
  })

type InviteValues = z.infer<typeof inviteSchema>

const suggestLocalPart = (email: string) =>
  (email.split("@")[0] ?? "").toLowerCase().replace(/[^a-z0-9._-]/g, "")

function InviteDialog({
  open,
  onOpenChange,
  mail,
  onDone,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  mail: Data["mail"]
  onDone: () => void
}) {
  const hasDomains = mail.domains.length > 0
  const form = useForm<InviteValues>({
    resolver: zodResolver(inviteSchema),
    defaultValues: {
      email: "",
      name: "",
      role: "member",
      personal: hasDomains,
      localPart: "",
      domainId: mail.domains[0]?.id ?? "",
      mailboxIds: [],
    },
  })
  const { errors, isSubmitting } = form.formState
  const personal = useWatch({ control: form.control, name: "personal" })
  const [result, setResult] = useState<{
    email: string
    link: string
    emailed: boolean
    emailError: string | null
  } | null>(null)

  const shared = mail.mailboxes.filter((m) => m.type === "shared")

  function handleOpenChange(next: boolean) {
    onOpenChange(next)
    if (!next) {
      form.reset()
      setResult(null)
    }
  }

  async function onSubmit(values: InviteValues) {
    try {
      const res = await createInvite({
        data: {
          email: values.email,
          name: values.name || undefined,
          role: values.role,
          mailboxes: values.mailboxIds.map((id) => ({ id, canSend: true })),
          personal: values.personal
            ? {
                domainId: values.domainId,
                localPart: values.localPart,
                displayName: values.name || values.email.split("@")[0],
              }
            : undefined,
        },
      })
      setResult({ ...res, email: values.email })
      onDone()
    } catch (err) {
      form.setError("root", { message: errorText(err) })
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {result ? (
          <>
            <DialogHeader>
              <DialogTitle>Invite created</DialogTitle>
              <DialogDescription>
                {result.emailed
                  ? `We emailed the invite to ${result.email}. You can also share this link.`
                  : `The invite email couldn't be sent${result.emailError ? ` (${result.emailError})` : ""}. Share this link instead.`}
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2">
              <Input
                readOnly
                value={result.link}
                aria-label="Invite link"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard.writeText(result.link)
                  toast.success("Link copied")
                }}
              >
                <HugeiconsIcon icon={Copy01Icon} strokeWidth={2} data-icon="inline-start" />
                Copy
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              The link works once and expires in 7 days.
            </p>
            <DialogFooter>
              <Button onClick={() => handleOpenChange(false)}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <form
            method="post"
            noValidate
            onSubmit={form.handleSubmit(onSubmit)}
            className="flex flex-col gap-4"
          >
            <DialogHeader>
              <DialogTitle>Invite a teammate</DialogTitle>
              <DialogDescription>
                They'll get a link to set their name and password.
              </DialogDescription>
            </DialogHeader>
            <FieldGroup>
              <Controller
                name="email"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="invite-email">
                      Their current email
                    </FieldLabel>
                    <Input
                      {...field}
                      id="invite-email"
                      type="email"
                      placeholder="alex@gmail.com"
                      aria-invalid={fieldState.invalid}
                      onChange={(e) => {
                        const current = form.getValues("localPart")
                        if (
                          !current ||
                          current === suggestLocalPart(field.value)
                        ) {
                          form.setValue(
                            "localPart",
                            suggestLocalPart(e.target.value)
                          )
                        }
                        field.onChange(e)
                      }}
                    />
                    <FieldDescription>
                      Where the invite goes. They'll also sign in with it.
                    </FieldDescription>
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                name="name"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor="invite-name">Name</FieldLabel>
                    <Input
                      {...field}
                      id="invite-name"
                      placeholder="Alex Smith"
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <Controller
                name="role"
                control={form.control}
                render={({ field }) => (
                  <FieldSet>
                    <FieldLegend variant="label">Role</FieldLegend>
                    <RadioGroup
                      value={field.value}
                      onValueChange={field.onChange}
                      className="grid-cols-2"
                    >
                      <FieldLabel className="flex items-center gap-2 font-normal">
                        <RadioGroupItem value="member" /> Member
                      </FieldLabel>
                      <FieldLabel className="flex items-center gap-2 font-normal">
                        <RadioGroupItem value="admin" /> Admin
                      </FieldLabel>
                    </RadioGroup>
                  </FieldSet>
                )}
              />
              {hasDomains && (
                <Controller
                  name="personal"
                  control={form.control}
                  render={({ field }) => (
                    <Field orientation="horizontal">
                      <FieldLabel htmlFor="invite-personal">
                        Create a personal mailbox
                      </FieldLabel>
                      <Switch
                        id="invite-personal"
                        checked={field.value}
                        onCheckedChange={field.onChange}
                      />
                    </Field>
                  )}
                />
              )}
              {personal && (
                <Controller
                  name="localPart"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="invite-local" className="sr-only">
                        Mailbox address
                      </FieldLabel>
                      <div className="flex items-center gap-2">
                        <Input
                          {...field}
                          id="invite-local"
                          placeholder="alex"
                          aria-invalid={fieldState.invalid}
                        />
                        <span className="text-sm text-muted-foreground">@</span>
                        {mail.domains.length > 1 ? (
                          <Controller
                            name="domainId"
                            control={form.control}
                            render={({ field: domainField }) => (
                              <Select
                                value={domainField.value}
                                onValueChange={domainField.onChange}
                                items={mail.domains.map((d) => ({
                                  value: d.id,
                                  label: d.name,
                                }))}
                              >
                                <SelectTrigger
                                  aria-label="Domain"
                                  className="min-w-36"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {mail.domains.map((d) => (
                                    <SelectItem key={d.id} value={d.id}>
                                      {d.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )}
                          />
                        ) : (
                          <span className="text-sm">
                            {mail.domains[0]?.name}
                          </span>
                        )}
                      </div>
                      <FieldError errors={[fieldState.error]} />
                    </Field>
                  )}
                />
              )}
              {shared.length > 0 && (
                <Controller
                  name="mailboxIds"
                  control={form.control}
                  render={({ field }) => (
                    <FieldSet>
                      <FieldLegend variant="label">Shared inboxes</FieldLegend>
                      <div className="flex flex-col gap-2">
                        {shared.map((m) => (
                          <FieldLabel
                            key={m.id}
                            className="flex items-center gap-2 font-normal"
                          >
                            <Checkbox
                              checked={field.value.includes(m.id)}
                              onCheckedChange={(v) =>
                                field.onChange(
                                  v
                                    ? [...field.value, m.id]
                                    : field.value.filter((id) => id !== m.id)
                                )
                              }
                            />
                            {m.displayName}{" "}
                            <span className="text-muted-foreground">
                              {m.address}
                            </span>
                          </FieldLabel>
                        ))}
                      </div>
                    </FieldSet>
                  )}
                />
              )}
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
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting && <Spinner data-icon="inline-start" />}
                Send invite
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

const resetSchema = z.object({ password: newPasswordField })

function ResetPasswordDialog({
  target,
  onClose,
}: {
  target: { id: string; name: string } | null
  onClose: () => void
}) {
  const form = useForm<z.infer<typeof resetSchema>>({
    resolver: zodResolver(resetSchema),
    defaultValues: { password: "" },
  })
  const { errors, isSubmitting } = form.formState

  function close() {
    form.reset()
    onClose()
  }

  async function onSubmit({ password }: z.infer<typeof resetSchema>) {
    if (!target) return
    try {
      await setUserPassword({ data: { userId: target.id, password } })
      toast.success(`Password updated for ${target.name}`)
      close()
    } catch (err) {
      form.setError("root", { message: errorText(err) })
    }
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={(next) => !next && close()}>
      <DialogContent className="sm:max-w-sm">
        <form
          method="post"
          noValidate
          onSubmit={form.handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>Set a new password</DialogTitle>
            <DialogDescription>
              For {target?.name}. They'll be signed out everywhere and need to
              use the new password.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Controller
              name="password"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="new-password">New password</FieldLabel>
                  <Input
                    {...field}
                    id="new-password"
                    type="password"
                    autoComplete="new-password"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldDescription>
                    At least 10 characters. Share it with them securely.
                  </FieldDescription>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <FieldError errors={[errors.root]} />
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting && <Spinner data-icon="inline-start" />}
              Set password
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
