import { zodResolver } from "@hookform/resolvers/zod"
import { createFileRoute, redirect, useRouter } from "@tanstack/react-router"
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
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { authClient } from "@/lib/auth-client"
import { emailField } from "@/lib/form-schemas"

export const Route = createFileRoute("/login")({
  beforeLoad: ({ context }) => {
    if (!context.boot.setupCompleted && !context.boot.hasAdmin)
      throw redirect({ to: "/setup" })
    if (context.boot.user) throw redirect({ to: "/" })
  },
  component: Login,
})

const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1, "Enter your password."),
})

function Login() {
  const { boot } = Route.useRouteContext()
  const router = useRouter()
  const form = useForm<z.infer<typeof loginSchema>>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  })
  const { errors, isSubmitting } = form.formState

  async function onSubmit(values: z.infer<typeof loginSchema>) {
    const { error } = await authClient.signIn.email(values)
    if (error) {
      form.setError("root", { message: error.message ?? "Couldn't sign in" })
      return
    }
    await router.invalidate()
    await router.navigate({ to: "/" })
  }

  return (
    <main className="flex min-h-svh items-center justify-center p-4 max-md:items-start max-md:px-1 max-md:pt-[18svh]">
      <Card className="w-full max-w-sm max-md:bg-transparent max-md:shadow-none max-md:ring-0">
        <CardHeader>
          <CardTitle className="max-md:text-2xl max-md:font-bold max-md:tracking-tight">Sign in to {boot.teamName ?? "Posto"}</CardTitle>
          <CardDescription>Use your work email and password.</CardDescription>
        </CardHeader>
        <CardContent>
          <form method="post" noValidate onSubmit={form.handleSubmit(onSubmit)}>
            <FieldGroup>
              <Controller
                name="email"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel htmlFor={field.name}>Email</FieldLabel>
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
                      autoComplete="current-password"
                      aria-invalid={fieldState.invalid}
                    />
                    <FieldError errors={[fieldState.error]} />
                  </Field>
                )}
              />
              <FieldError errors={[errors.root]} />
              <Button type="submit" size="lg" disabled={isSubmitting}>
                {isSubmitting && <Spinner data-icon="inline-start" />}
                Sign in
              </Button>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
