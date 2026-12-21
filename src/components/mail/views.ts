import {
  ArchiveIcon,
  FileIcon,
  PaperPlaneTiltIcon,
  StarIcon,
  TrashIcon,
  TrayIcon,
  UserCircleIcon,
  WarningOctagonIcon,
} from "@phosphor-icons/react"
import type { View } from "@/lib/mail-views"

export const VIEW_META: Record<View, { label: string; icon: typeof TrayIcon; sharedOnly?: boolean }> = {
  inbox: { label: "Inbox", icon: TrayIcon },
  starred: { label: "Starred", icon: StarIcon },
  assigned: { label: "Assigned to me", icon: UserCircleIcon, sharedOnly: true },
  drafts: { label: "Drafts", icon: FileIcon },
  sent: { label: "Sent", icon: PaperPlaneTiltIcon },
  archive: { label: "Archive", icon: ArchiveIcon },
  spam: { label: "Spam", icon: WarningOctagonIcon },
  trash: { label: "Trash", icon: TrashIcon },
}

export const VIEW_ORDER: View[] = ["inbox", "starred", "assigned", "drafts", "sent", "archive", "spam", "trash"]
