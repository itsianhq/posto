import { zodResolver } from "@hookform/resolvers/zod"
import {
  Link,
  createFileRoute,
  redirect,
  useRouter,
} from "@tanstack/react-router"
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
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
import { Separator } from "@/components/ui/separator"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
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
    <div className="min-h-svh bg-background">
      <header className="border-b">
        <div className="mx-auto flex max-w-2xl items-center gap-4 px-4 py-3">
          <Button variant="ghost" size="sm" render={<Link to="/mail" />}>
            <HugeiconsIcon icon={ArrowLeft02Icon} strokeWidth={2} data-icon="inline-start" />
            Mail
          </Button>
          <span className="text-sm font-semibold">Settings</span>
        </div>
      </header>
      <main className="mx-auto flex max-w-2xl flex-col gap-8 px-4 py-6">
        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Profile</h2>
          <NameForm user={data.user} />
        </section>

        <Separator />

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Appearance</h2>
          <ThemePicker />
        </section>

        <Separator />

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Notifications</h2>
          <NotificationSettings />
        </section>

        <Separator />

        <section className="flex flex-col gap-3">
          <h2 className="text-sm font-medium">Password</h2>
          <PasswordForm />
        </section>

        <Separator />

        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-sm font-medium">Signatures</h2>
            <p className="text-xs text-muted-foreground">
              Each mailbox has its own signature, shared by everyone who sends
              from it.
            </p>
          </div>
          {data.mailboxes.map((m) => (
            <div key={m.id} className="flex flex-col gap-2">
              <span className="text-sm">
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
        </section>
      </main>
    </div>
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
          className="self-start"
          disabled={isSubmitting}
        >
          {isSubmitting && <Spinner data-icon="inline-start" />}
          Change password
        </Button>
      </FieldGroup>
    </form>
  )
}
