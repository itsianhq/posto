import { z } from "zod"

export const nameField = z
  .string()
  .trim()
  .min(1, "This can't be empty.")
  .max(80, "Use 80 characters or fewer.")

export const emailField = z.email("Enter a valid email address.")

export const newPasswordField = z
  .string()
  .min(10, "Use at least 10 characters.")
  .max(128, "Use 128 characters or fewer.")

export const localPartField = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an address.")
  .regex(
    /^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/,
    "Use letters, numbers, dots, dashes or underscores."
  )

export const tokenFormSchema = z.object({
  token: z.string().trim().min(20, "Paste the whole token."),
})

export type TokenFormValues = z.infer<typeof tokenFormSchema>
