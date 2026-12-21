import { useCallback, useEffect, useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router"
import {
  CheckCircleIcon,
  CircleIcon,
  WarningIcon,
  XCircleIcon,
} from "@phosphor-icons/react"
import { cn } from "cn"
import { Controller, useForm, useWatch } from "react-hook-form"
import { z } from "zod"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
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
import { toast } from "@/components/ui/toast"
import { TokenField, TokenInstructions } from "@/components/setup/token-field"
import {
  emailField,
  localPartField,
  nameField,
  newPasswordField,
  tokenFormSchema,
} from "@/lib/form-schemas"
import type { TokenFormValues } from "@/lib/form-schemas"
import {
  claimInstance,
  completeSetup,
  createAdmin,
  createMailboxFn,
  listDomainsAndMailboxes,
  listSetupZones,
  refreshDomainFn,
  sendTestEmail,
  setupDomainFn,
} from "@/server/fns/setup"

type Step = "claim" | "admin" | "domains" | "mailboxes" | "test"

const STEPS: Array<{ id: Step; label: string }> = [
  { id: "claim", label: "Connect Cloudflare" },
  { id: "admin", label: "Admin account" },
  { id: "domains", label: "Domains" },
  { id: "mailboxes", label: "Mailboxes" },
  { id: "test", label: "Test email" },
]

export const Route = createFileRoute("/setup")({
  beforeLoad: ({ context }) => {
    const { boot } = context
    if (boot.setupCompleted) throw redirect({ to: "/" })
    if (boot.hasAdmin && !boot.user) throw redirect({ to: "/login" })
  },
  component: SetupPage,
})

function errorMessage(err: unknown) {
  return err instanceof Error ? err.message : String(err)
}

function SetupPage() {
  const { boot } = Route.useRouteContext()
  const initial: Step = boot.hasAdmin
    ? "domains"
    : boot.claimed
      ? "admin"
      : "claim"
  const [step, setStep] = useState<Step>(initial)
  const [token, setToken] = useState("")
  const index = STEPS.findIndex((s) => s.id === step)

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-3xl flex-col gap-6 px-4 py-10 md:flex-row md:gap-10 md:py-16">
      <aside className="flex shrink-0 flex-col gap-4 md:w-48">
        <div>
          <p className="text-sm font-semibold">Posto</p>
          <p className="text-xs text-muted-foreground">Set up your team mail</p>
        </div>
        <ol className="flex gap-3 overflow-x-auto text-xs md:flex-col md:gap-2">
          {STEPS.map((s, i) => (
            <li
              key={s.id}
              aria-current={s.id === step ? "step" : undefined}
              className={cn(
                "flex shrink-0 items-center gap-2",
                i < index && "text-muted-foreground",
                i > index && "text-muted-foreground/60",
                s.id === step && "font-medium text-foreground"
              )}
            >
              {i < index ? (
                <CheckCircleIcon
                  weight="fill"
                  className="size-4 text-primary"
                />
              ) : (
                <span className="flex size-4 items-center justify-center rounded-full border text-[0.625rem]">
                  {i + 1}
                </span>
              )}
              {s.label}
            </li>
          ))}
        </ol>
      </aside>

      <section className="min-w-0 flex-1">
        {step === "claim" && (
          <ClaimStep
            token={token}
            setToken={setToken}
            onDone={() => setStep("admin")}
          />
        )}
        {step === "admin" && <AdminStep onDone={() => setStep("domains")} />}
        {step === "domains" && (
          <DomainsStep
            token={token}
            setToken={setToken}
            onDone={() => setStep("mailboxes")}
          />
        )}
        {step === "mailboxes" && (
          <MailboxesStep
            defaultName={boot.user?.name ?? ""}
            onBack={() => setStep("domains")}
            onDone={() => setStep("test")}
          />
        )}
        {step === "test" && (
          <TestStep
            defaultTo={boot.user?.email ?? ""}
            onBack={() => setStep("mailboxes")}
          />
        )}
      </section>
    </main>
  )
}

function ClaimStep({
  token,
  setToken,
  onDone,
}: {
  token: string
  setToken: (t: string) => void
  onDone: () => void
}) {
  const form = useForm<TokenFormValues>({
    resolver: zodResolver(tokenFormSchema),
    defaultValues: { token },
  })
  const { isSubmitting } = form.formState

  async function onSubmit(values: TokenFormValues) {
    try {
      const res = await claimInstance({ data: values })
      setToken(values.token)
      toast.success(`Connected to ${res.accountName}`)
      onDone()
    } catch (err) {
      form.setError("token", { message: errorMessage(err) })
    }
  }

  return (
    <Card>
      <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
        <CardHeader>
          <CardTitle>Connect your Cloudflare account</CardTitle>
          <CardDescription>
            This proves you own this deployment, and lets Posto set up email on
            your domains with one click.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <TokenInstructions />
          <TokenField control={form.control} />
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting && <Spinner data-icon="inline-start" />}
            Continue
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

const adminSchema = z.object({
  teamName: nameField,
  name: nameField,
  email: emailField,
  password: newPasswordField,
})

function AdminStep({ onDone }: { onDone: () => void }) {
  const router = useRouter()
  const form = useForm<z.infer<typeof adminSchema>>({
    resolver: zodResolver(adminSchema),
    defaultValues: { teamName: "", name: "", email: "", password: "" },
  })
  const { errors, isSubmitting } = form.formState

  async function onSubmit(values: z.infer<typeof adminSchema>) {
    try {
      await createAdmin({ data: values })
      await router.invalidate()
      onDone()
    } catch (err) {
      form.setError("root", { message: errorMessage(err) })
    }
  }

  return (
    <Card>
      <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
        <CardHeader>
          <CardTitle>Create the admin account</CardTitle>
          <CardDescription>
            You'll sign in with this. Use an email you can already read, like
            your current personal or work address.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Controller
              name="teamName"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Team name</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    placeholder="Acme"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="name"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Your name</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    autoComplete="name"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="email"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Sign-in email</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    type="email"
                    autoComplete="email"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="password"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Password</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    type="password"
                    autoComplete="new-password"
                    aria-invalid={fieldState.invalid}
                  />
                  {fieldState.invalid ? (
                    <FieldError errors={[fieldState.error]} />
                  ) : (
                    <FieldDescription>At least 10 characters.</FieldDescription>
                  )}
                </Field>
              )}
            />
            <FieldError errors={[errors.root]} />
          </FieldGroup>
        </CardContent>
        <CardFooter className="justify-end">
          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting && <Spinner data-icon="inline-start" />}
            Create account
          </Button>
        </CardFooter>
      </form>
    </Card>
  )
}

type Zone = Awaited<ReturnType<typeof listSetupZones>>[number]
type SetupResult = Awaited<ReturnType<typeof setupDomainFn>>

function DomainsStep({
  token,
  setToken,
  onDone,
}: {
  token: string
  setToken: (t: string) => void
  onDone: () => void
}) {
  const [zones, setZones] = useState<Zone[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyZone, setBusyZone] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, SetupResult>>({})

  const [initialToken] = useState(token)
  const form = useForm<TokenFormValues>({
    resolver: zodResolver(tokenFormSchema),
    defaultValues: { token },
  })
  const { setError } = form

  const load = useCallback(
    async (value: string) => {
      setLoading(true)
      try {
        setZones(await listSetupZones({ data: { token: value } }))
      } catch (err) {
        setError("token", { message: errorMessage(err) })
      } finally {
        setLoading(false)
      }
    },
    [setError]
  )

  useEffect(() => {
    if (initialToken) void load(initialToken)
  }, [initialToken, load])

  async function onSubmit(values: TokenFormValues) {
    setToken(values.token)
    await load(values.token)
  }

  async function setUp(zone: Zone, allowExistingMx = false) {
    setBusyZone(zone.id)
    try {
      const res = await setupDomainFn({
        data: { token, zoneId: zone.id, zoneName: zone.name, allowExistingMx },
      })
      setResults((r) => ({ ...r, [zone.id]: res }))
      if (res.ok) {
        toast.success(`${zone.name} is set up`)
        await load(token)
      }
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusyZone(null)
    }
  }

  async function refresh(zone: Zone) {
    if (!zone.domainId) return
    setBusyZone(zone.id)
    try {
      const res = await refreshDomainFn({
        data: { token, domainId: zone.domainId },
      })
      if (res.sendingStatus !== "ready")
        toast("Sending DNS is still propagating")
      await load(token)
    } catch (err) {
      toast.error(errorMessage(err))
    } finally {
      setBusyZone(null)
    }
  }

  const configured = zones?.filter((zone) => zone.domainId) ?? []

  return (
    <Card>
      <CardHeader>
        <CardTitle>Choose your email domains</CardTitle>
        <CardDescription>
          One click turns on receiving and sending for a domain in your
          Cloudflare account. You can add more later.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {zones === null ? (
          <form
            className="flex flex-col gap-4"
            noValidate
            onSubmit={form.handleSubmit(onSubmit)}
          >
            <TokenInstructions />
            <TokenField control={form.control} />
            <Button type="submit" className="self-end" disabled={loading}>
              {loading && <Spinner data-icon="inline-start" />}
              Load domains
            </Button>
          </form>
        ) : zones.length === 0 ? (
          <Alert>
            <AlertTitle>No domains found</AlertTitle>
            <AlertDescription>
              Add a domain to your Cloudflare account first, then come back and
              reload.
            </AlertDescription>
          </Alert>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border">
            {zones.map((zone) => {
              const result = results[zone.id]
              const busy = busyZone === zone.id
              const mxConflict = result?.steps.find(
                (s) => s.step === "mx" && !s.ok
              )
              return (
                <li key={zone.id} className="flex flex-col gap-3 p-3">
                  <div className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {zone.name}
                    </span>
                    {zone.domainId ? (
                      <>
                        <Badge
                          variant={
                            zone.sendingStatus === "ready"
                              ? "secondary"
                              : "outline"
                          }
                        >
                          {zone.sendingStatus === "ready"
                            ? "Ready"
                            : "Sending pending"}
                        </Badge>
                        {zone.sendingStatus !== "ready" && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => refresh(zone)}
                          >
                            {busy && <Spinner data-icon="inline-start" />}
                            Check
                          </Button>
                        )}
                      </>
                    ) : (
                      <Button
                        size="sm"
                        disabled={busy || busyZone !== null}
                        onClick={() => setUp(zone)}
                      >
                        {busy && <Spinner data-icon="inline-start" />}
                        Set up
                      </Button>
                    )}
                  </div>
                  {result && <StepList steps={result.steps} />}
                  {mxConflict && (
                    <Button
                      size="sm"
                      variant="destructive"
                      className="self-start"
                      disabled={busy}
                      onClick={() => setUp(zone, true)}
                    >
                      Replace existing mail setup
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
      <CardFooter className="justify-between">
        <span className="text-xs text-muted-foreground">
          {configured.length > 0
            ? `${configured.length} domain${configured.length > 1 ? "s" : ""} set up`
            : ""}
        </span>
        <Button size="lg" disabled={configured.length === 0} onClick={onDone}>
          Continue
        </Button>
      </CardFooter>
    </Card>
  )
}

function StepList({ steps }: { steps: SetupResult["steps"] }) {
  return (
    <ul className="flex flex-col gap-1 text-xs">
      {steps.map((s) => (
        <li key={s.step} className="flex items-start gap-2">
          {!s.ok ? (
            <XCircleIcon
              weight="fill"
              className="mt-0.5 size-3.5 shrink-0 text-destructive"
            />
          ) : s.warning ? (
            <WarningIcon
              weight="fill"
              className="mt-0.5 size-3.5 shrink-0 text-amber-500"
            />
          ) : (
            <CheckCircleIcon
              weight="fill"
              className="mt-0.5 size-3.5 shrink-0 text-primary"
            />
          )}
          <span className={cn(!s.ok && "text-destructive")}>{s.detail}</span>
        </li>
      ))}
    </ul>
  )
}

type Overview = Awaited<ReturnType<typeof listDomainsAndMailboxes>>

function useOverview() {
  const [data, setData] = useState<Overview | null>(null)
  const reload = useCallback(
    async () => setData(await listDomainsAndMailboxes()),
    []
  )
  useEffect(() => {
    void reload()
  }, [reload])
  return { data, reload }
}

const mailboxSchema = z.object({
  type: z.enum(["personal", "shared"]),
  localPart: localPartField,
  domainId: z.string(),
  displayName: nameField,
})

function MailboxesStep({
  defaultName,
  onBack,
  onDone,
}: {
  defaultName: string
  onBack: () => void
  onDone: () => void
}) {
  const { data, reload } = useOverview()
  const form = useForm<z.infer<typeof mailboxSchema>>({
    resolver: zodResolver(mailboxSchema),
    defaultValues: {
      type: "personal",
      localPart: defaultName.split(" ")[0]?.toLowerCase() ?? "",
      domainId: "",
      displayName: defaultName,
    },
  })
  const { errors, isSubmitting } = form.formState
  const type = useWatch({ control: form.control, name: "type" })
  const firstDomain = data?.domains[0]

  async function onSubmit(values: z.infer<typeof mailboxSchema>) {
    const domain =
      data?.domains.find((d) => d.id === values.domainId) ?? firstDomain
    if (!domain) return
    try {
      await createMailboxFn({ data: { ...values, domainId: domain.id } })
      toast.success(`${values.localPart}@${domain.name} created`)
      await reload()
      form.reset({
        type: "shared",
        localPart: "",
        domainId: domain.id,
        displayName: "",
      })
    } catch (err) {
      form.setError("root", { message: errorMessage(err) })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Create mailboxes</CardTitle>
        <CardDescription>
          Start with your own address. Shared inboxes like hello@ or support@
          are read and answered by the whole team.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {data && data.mailboxes.length > 0 && (
          <ul className="flex flex-col divide-y rounded-lg border text-sm">
            {data.mailboxes.map((m) => (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 truncate">
                  {m.displayName}{" "}
                  <span className="text-muted-foreground">
                    &lt;{m.address}&gt;
                  </span>
                </span>
                <Badge variant="outline">{m.type}</Badge>
              </li>
            ))}
          </ul>
        )}
        <form noValidate onSubmit={form.handleSubmit(onSubmit)}>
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
                      <RadioGroupItem value="personal" /> Personal
                    </FieldLabel>
                    <FieldLabel className="flex items-center gap-2 font-normal">
                      <RadioGroupItem value="shared" /> Shared inbox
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
                  <FieldLabel htmlFor={field.name}>Address</FieldLabel>
                  <div className="flex items-center gap-2">
                    <Input
                      {...field}
                      id={field.name}
                      placeholder={type === "shared" ? "support" : "you"}
                      aria-invalid={fieldState.invalid}
                    />
                    <span className="text-sm text-muted-foreground">@</span>
                    {data && data.domains.length > 1 ? (
                      <Controller
                        name="domainId"
                        control={form.control}
                        render={({ field: domainField }) => (
                          <Select
                            value={domainField.value || firstDomain?.id}
                            onValueChange={domainField.onChange}
                            items={data.domains.map((d) => ({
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
                              {data.domains.map((d) => (
                                <SelectItem key={d.id} value={d.id}>
                                  {d.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      />
                    ) : (
                      <span className="text-sm">{firstDomain?.name}</span>
                    )}
                  </div>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <Controller
              name="displayName"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Display name</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    placeholder={
                      type === "shared" ? "Acme Support" : "Your name"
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
            <FieldError errors={[errors.root]} />
            <Button
              type="submit"
              variant="outline"
              className="self-start"
              disabled={isSubmitting || !firstDomain}
            >
              {isSubmitting && <Spinner data-icon="inline-start" />}
              Add mailbox
            </Button>
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter className="justify-between">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" disabled={!data?.mailboxes.length} onClick={onDone}>
          Continue
        </Button>
      </CardFooter>
    </Card>
  )
}

const testSchema = z.object({ mailboxId: z.string(), to: emailField })

function TestStep({
  defaultTo,
  onBack,
}: {
  defaultTo: string
  onBack: () => void
}) {
  const router = useRouter()
  const { data } = useOverview()
  const form = useForm<z.infer<typeof testSchema>>({
    resolver: zodResolver(testSchema),
    defaultValues: { mailboxId: "", to: defaultTo },
  })
  const [status, setStatus] = useState<
    | { kind: "idle" }
    | { kind: "sending"; attempt: number }
    | { kind: "sent" }
    | { kind: "error"; message: string }
  >({ kind: "idle" })
  const [finishing, setFinishing] = useState(false)

  const firstMailbox = data?.mailboxes[0]

  async function send(values: z.infer<typeof testSchema>) {
    const mailboxId = values.mailboxId || firstMailbox?.id
    if (!mailboxId) return
    for (let attempt = 1; attempt <= 6; attempt++) {
      setStatus({ kind: "sending", attempt })
      try {
        const res = await sendTestEmail({ data: { mailboxId, to: values.to } })
        if (res.ok) {
          setStatus({ kind: "sent" })
          return
        }
        if (!res.retry || attempt === 6) {
          setStatus({ kind: "error", message: res.message })
          return
        }
      } catch (err) {
        setStatus({ kind: "error", message: errorMessage(err) })
        return
      }
      await new Promise((r) => setTimeout(r, 15_000))
    }
  }

  async function finish() {
    setFinishing(true)
    try {
      await completeSetup()
      await router.invalidate()
      await router.navigate({ to: "/" })
    } catch (err) {
      toast.error(errorMessage(err))
      setFinishing(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Send a test email</CardTitle>
        <CardDescription>
          Check that mail leaves your domain. Reply to it afterwards to test
          receiving.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={form.handleSubmit(send)}>
          <FieldGroup>
            {data && data.mailboxes.length > 1 && (
              <Controller
                name="mailboxId"
                control={form.control}
                render={({ field }) => (
                  <Field>
                    <FieldLabel>From</FieldLabel>
                    <Select
                      value={field.value || firstMailbox?.id}
                      onValueChange={field.onChange}
                      items={data.mailboxes.map((m) => ({
                        value: m.id,
                        label: m.address,
                      }))}
                    >
                      <SelectTrigger aria-label="From mailbox">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {data.mailboxes.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.address}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Field>
                )}
              />
            )}
            <Controller
              name="to"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor={field.name}>Send to</FieldLabel>
                  <Input
                    {...field}
                    id={field.name}
                    type="email"
                    aria-invalid={fieldState.invalid}
                  />
                  <FieldDescription>
                    An address outside Posto, like your personal email.
                  </FieldDescription>
                  <FieldError errors={[fieldState.error]} />
                </Field>
              )}
            />
            <div className="flex items-center gap-3">
              <Button
                type="submit"
                variant="outline"
                disabled={!firstMailbox || status.kind === "sending"}
              >
                {status.kind === "sending" && (
                  <Spinner data-icon="inline-start" />
                )}
                Send test
              </Button>
              <TestStatus status={status} />
            </div>
          </FieldGroup>
        </form>
      </CardContent>
      <CardFooter className="justify-between">
        <Button variant="ghost" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" onClick={finish} disabled={finishing}>
          {finishing && <Spinner data-icon="inline-start" />}
          {status.kind === "sent" ? "Finish setup" : "Skip and finish"}
        </Button>
      </CardFooter>
    </Card>
  )
}

function TestStatus({
  status,
}: {
  status:
    | { kind: "idle" }
    | { kind: "sending"; attempt: number }
    | { kind: "sent" }
    | { kind: "error"; message: string }
}) {
  if (status.kind === "idle") return null
  if (status.kind === "sending")
    return (
      <span className="text-xs text-muted-foreground">
        {status.attempt > 1
          ? "Waiting for Cloudflare to activate sending…"
          : "Sending…"}
      </span>
    )
  if (status.kind === "sent")
    return (
      <span className="flex items-center gap-1 text-xs text-primary">
        <CheckCircleIcon weight="fill" className="size-3.5" /> Sent. Check your
        inbox.
      </span>
    )
  return (
    <span className="flex items-start gap-1 text-xs text-destructive">
      <CircleIcon className="mt-0.5 size-3.5 shrink-0" /> {status.message}
    </span>
  )
}
