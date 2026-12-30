import { zodResolver } from "@hookform/resolvers/zod"
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router"
import { Controller, useForm } from "react-hook-form"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { PageBar } from "@/components/page-bar"
import { NotificationSettings } from "@/components/notifications"
import { ThemePicker } from "@/components/theme-toggle"
import { SignatureEditor } from "@/components/compose/signature-editor"
import { authClient } from "@/lib/auth-client"
import { nameField, newPasswordField } from "@/lib/form-schemas"
import { getMySettings, updateMailbox } from "@/server/fns/admin"

export const Route = createFileRoute("/settings")({
  beforeLoad: ({ context }) => {
    if (!context.boot.user) throw redirect({ to: "/login" })
  },
  loader: () => getMySettings(),
  component: SettingsPage,
})

function SettingsPage() {
  const data = Route.useLoaderData()
  const router = useRouter()
  return (
    <div className="min-h-svh bg-background max-md:bg-muted/50 dark:max-md:bg-background">
      <PageBar title="Settings" width="max-w-2xl" />
      <main className="mx-auto flex max-w-2xl flex-col px-4 py-6 max-md:gap-6 max-md:pt-5 max-md:pb-[calc(env(safe-area-inset-bottom)+2rem)] md:gap-8">
        <Section title="Profile">
          <NameForm user={data.user} />
        </Section>
        <Section title="Appearance">
          <ThemePicker />
        </Section>
        <Section title="Notifications">
          <NotificationSettings />
        </Section>
        <Section title="Password">
          <PasswordForm />
        </Section>
        <Section
          title="Signatures"
          description="Each mailbox has its own signature, shared by everyone who sends from it."
        >
          {data.mailboxes.map((m) => (
            <div key={m.id} className="flex flex-col gap-2">
              <span className="text-sm [overflow-wrap:anywhere]">
                {m.displayName}{" "}
                <span className="text-muted-foreground">{m.address}</span>
              </span>
              <SignatureEditor
                initial={m.signatureHtml}
                onSave={async (html) => {
                  try {
                    await updateMailbox({
                      data: { mailboxId: m.id, signatureHtml: html },
                    })
                    toast.success("Signature saved")
                    await router.invalidate()
                  } catch (err) {
                    toast.error(
                      err instanceof Error ? err.message : String(err)
                    )
                  }
                }}
              />
            </div>
          ))}
          {data.mailboxes.length === 0 && (
            <p className="text-sm text-muted-foreground">
              You don't have any mailboxes yet.
            </p>
          )}
        </Section>
      </main>
    </div>
  )
}

/** Divided by lines on a wide screen, and grouped into cards on a phone. */
function Section({
  title,
  description,
  children,
}: {
  title: string
  description?: string
  children: React.ReactNode
}) {
  return (
    <section className="flex flex-col gap-3 not-first:md:border-t not-first:md:pt-8">
      <div className="max-md:px-1">
        <h2 className="text-sm font-medium max-md:text-base max-md:font-semibold">
          {title}
        </h2>
        {description && (
          <p className="text-xs text-muted-foreground max-md:text-sm">
            {description}
          </p>
        )}
      </div>
      <div className="flex flex-col gap-4 max-md:rounded-3xl max-md:bg-card max-md:p-4 max-md:ring-1 max-md:ring-foreground/5">
        {children}
      </div>
    </section>
  )
}

const profileSchema = z.object({ name: nameField })

function NameForm({ user }: { user: { name: string; email: string } }) {
  const router = useRouter()
  const form = useForm<z.infer<typeof profileSchema>>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: user.name },
  })
  const { isDirty, isSubmitting } = form.formState

  async function onSubmit(values: z.infer<typeof profileSchema>) {
    const { error } = await authClient.updateUser(values)
    if (error) {
      form.setError("name", { message: error.message ?? "Couldn't save" })
      return
    }
    form.reset(values)
    toast.success("Name saved")
    await router.invalidate()
  }

  return (
    <form method="post" noValidate onSubmit={form.handleSubmit(onSubmit)}>
      <Controller
        name="name"
        control={form.control}
        render={({ field, fieldState }) => (
          <Field data-invalid={fieldState.invalid}>
            <FieldLabel htmlFor={field.name}>Name</FieldLabel>
            <div className="flex gap-2">
              <Input
                {...field}
                id={field.name}
                autoComplete="name"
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
            <FieldDescription>Signed in as {user.email}.</FieldDescription>
            <FieldError errors={[fieldState.error]} />
          </Field>
        )}
      />
    </form>
  )
}

const passwordSchema = z
  .object({
    current: z.string().min(1, "Enter your current password."),
    next: newPasswordField,
    confirm: z.string(),
  })
  .refine((v) => v.next === v.confirm, {
    path: ["confirm"],
    message: "The new passwords don't match.",
  })

function PasswordForm() {
  const form = useForm<z.infer<typeof passwordSchema>>({
    resolver: zodResolver(passwordSchema),
    defaultValues: { current: "", next: "", confirm: "" },
  })
  const { errors, isSubmitting } = form.formState

  async function onSubmit(values: z.infer<typeof passwordSchema>) {
    const { error } = await authClient.changePassword({
      currentPassword: values.current,
      newPassword: values.next,
      revokeOtherSessions: true,
    })
    if (error) {
      form.setError("root", {
        message: error.message ?? "Couldn't change the password.",
      })
      return
    }
    form.reset()
    toast.success("Password changed. Other devices were signed out.")
  }

  return (
    <form method="post" noValidate onSubmit={form.handleSubmit(onSubmit)}>
      <FieldGroup>
        <Controller
          name="current"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Current password</FieldLabel>
              <Input
                {...field}
                id={field.name}
                type="password"
                autoComplete="current-password"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <Controller
          name="next"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>New password</FieldLabel>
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
        <Controller
          name="confirm"
          control={form.control}
          render={({ field, fieldState }) => (
            <Field data-invalid={fieldState.invalid}>
              <FieldLabel htmlFor={field.name}>Confirm new password</FieldLabel>
              <Input
                {...field}
                id={field.name}
                type="password"
                autoComplete="new-password"
                aria-invalid={fieldState.invalid}
              />
              <FieldError errors={[fieldState.error]} />
            </Field>
          )}
        />
        <FieldError errors={[errors.root]} />
        <Button
          type="submit"
          variant="outline"
          className="self-start max-md:self-stretch"
          disabled={isSubmitting}
        >
          {isSubmitting && <Spinner data-icon="inline-start" />}
          Change password
        </Button>
      </FieldGroup>
    </form>
  )
}
