import { zodResolver } from "@hookform/resolvers/zod"
import { createFileRoute, useRouter } from "@tanstack/react-router"
import { Controller, useForm } from "react-hook-form"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { nameField, newPasswordField } from "@/lib/form-schemas"
import { acceptInvite, getInvite } from "@/server/fns/admin"

export const Route = createFileRoute("/invite/$token")({
  loader: ({ params }) => getInvite({ data: { token: params.token } }),
  component: InvitePage,
})

const inviteSchema = z
  .object({ name: nameField, password: newPasswordField, confirm: z.string() })
  .refine((v) => v.password === v.confirm, {
    path: ["confirm"],
    message: "The passwords don't match.",
  })

function InvitePage() {
  const invite = Route.useLoaderData()
  const { token } = Route.useParams()
  const router = useRouter()
  const form = useForm<z.infer<typeof inviteSchema>>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { name: "", password: "", confirm: "" },
  })
  const { errors, isSubmitting } = form.formState

  if (!invite.ok) {
    return (
      <main className="flex min-h-svh items-center justify-center p-4 max-md:items-start max-md:px-1 max-md:pt-[max(2rem,8svh)]">
        <Card className="w-full max-w-sm max-md:bg-transparent max-md:shadow-none max-md:ring-0">
          <CardHeader>
            <CardTitle className="max-md:text-2xl max-md:font-bold max-md:tracking-tight">Invite not available</CardTitle>
            <CardDescription>{invite.reason}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              onClick={() => router.navigate({ to: "/login" })}
            >
              Go to sign in
            </Button>
          </CardContent>
        </Card>
      </main>
    )
  }

  async function onSubmit({ name, password }: z.infer<typeof inviteSchema>) {
    try {
      await acceptInvite({ data: { token, name, password } })
      await router.invalidate()
      await router.navigate({ to: "/mail" })
    } catch (err) {
      form.setError("root", {
        message: err instanceof Error ? err.message : String(err),
      })
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center p-4 max-md:items-start max-md:px-1 max-md:pt-[max(2rem,8svh)]">
      <Card className="w-full max-w-sm max-md:bg-transparent max-md:shadow-none max-md:ring-0">
        <CardHeader>
          <CardTitle className="max-md:text-2xl max-md:font-bold max-md:tracking-tight">Join {invite.teamName}</CardTitle>
          <CardDescription>
            {invite.mailboxes.length > 0
              ? `You'll have access to ${invite.mailboxes.join(", ")}.`
              : "Set up your account to get started."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form method="post" noValidate onSubmit={form.handleSubmit(onSubmit)}>
            <FieldGroup>
              <Field data-disabled>
                <FieldLabel htmlFor="email">Sign-in email</FieldLabel>
                <Input id="email" value={invite.email} readOnly disabled />
              </Field>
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
                      <FieldDescription>
                        At least 10 characters.
                      </FieldDescription>
                    )}
                  </Field>
                )}
              />
              <Controller
                name="confirm"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>
                      Confirm password
                    </FieldLabel>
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
              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting && <Spinner data-icon="inline-start" />}
                Create account
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
