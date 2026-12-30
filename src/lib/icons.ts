import type { ComponentProps } from "react"
import type { HugeiconsIcon } from "@hugeicons/react"
import { ReplyIcon } from "@hugeicons/core-free-icons"

/** An icon's drawing, for components that take one as a prop: `<HugeiconsIcon icon={icon} />`. */
export type IconData = ComponentProps<typeof HugeiconsIcon>["icon"]

/** Hugeicons has no forward arrow to match its reply arrow, so this is the reply arrow mirrored. */
export const ForwardMailIcon: IconData = ReplyIcon.map(
  ([tag, attrs]) => [tag, { ...attrs, transform: "matrix(-1 0 0 1 24 0)" }] as const,
)
