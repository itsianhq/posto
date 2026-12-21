export const FOLDERS = ["inbox", "archive", "trash", "spam", "sent", "drafts"] as const
export type Folder = (typeof FOLDERS)[number]

export const VIEWS = [...FOLDERS, "starred", "assigned"] as const
export type View = (typeof VIEWS)[number]

export function isView(value: string): value is View {
  return (VIEWS as readonly string[]).includes(value)
}
