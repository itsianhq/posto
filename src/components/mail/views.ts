import { ArchiveIcon, Delete02Icon, File02Icon, InboxIcon, SentIcon, SpamIcon, StarIcon, UserCircleIcon } from "@hugeicons/core-free-icons"
import { type IconData } from "@/lib/icons"
import type { View } from "@/lib/mail-views"

export const VIEW_META: Record<View, { label: string; icon: IconData; sharedOnly?: boolean }> = {
  inbox: { label: "Inbox", icon: InboxIcon },
  starred: { label: "Starred", icon: StarIcon },
  assigned: { label: "Assigned to me", icon: UserCircleIcon, sharedOnly: true },
  drafts: { label: "Drafts", icon: File02Icon },
  sent: { label: "Sent", icon: SentIcon },
  archive: { label: "Archive", icon: ArchiveIcon },
  spam: { label: "Spam", icon: SpamIcon },
  trash: { label: "Trash", icon: Delete02Icon },
}

export const VIEW_ORDER: View[] = ["inbox", "starred", "assigned", "drafts", "sent", "archive", "spam", "trash"]
