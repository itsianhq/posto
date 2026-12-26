import { z } from "zod"

export const LABEL_COLORS = ["neutral", "red", "orange", "amber", "green", "teal", "blue", "violet", "pink"] as const
export type LabelColor = (typeof LABEL_COLORS)[number]

export type LabelInfo = { id: string; name: string; color: string }

// Full class strings so Tailwind can see them.
const DOT: Record<LabelColor, string> = {
  neutral: "bg-neutral-400",
  red: "bg-red-500",
  orange: "bg-orange-500",
  amber: "bg-amber-500",
  green: "bg-green-600",
  teal: "bg-teal-500",
  blue: "bg-blue-500",
  violet: "bg-violet-500",
  pink: "bg-pink-500",
}

const CHIP: Record<LabelColor, string> = {
  neutral: "bg-neutral-500/10 text-neutral-700 dark:text-neutral-300",
  red: "bg-red-500/10 text-red-700 dark:text-red-300",
  orange: "bg-orange-500/10 text-orange-700 dark:text-orange-300",
  amber: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  green: "bg-green-600/10 text-green-700 dark:text-green-300",
  teal: "bg-teal-500/10 text-teal-700 dark:text-teal-300",
  blue: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  violet: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  pink: "bg-pink-500/10 text-pink-700 dark:text-pink-300",
}

function asColor(color: string): LabelColor {
  return (LABEL_COLORS as readonly string[]).includes(color) ? (color as LabelColor) : "neutral"
}

export const labelDotClass = (color: string) => DOT[asColor(color)]
export const labelChipClass = (color: string) => CHIP[asColor(color)]

export const LABEL_NAME_MAX = 40

export const labelNameField = z
  .string()
  .trim()
  .min(1, "Give the label a name.")
  .max(LABEL_NAME_MAX, `Use ${LABEL_NAME_MAX} characters or fewer.`)
  .refine((v) => !v.includes('"'), "Labels can't contain double quotes.")
