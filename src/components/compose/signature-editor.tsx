import { useState } from "react"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { ComposeEditor, EditorToolbar, useComposeEditor } from "@/components/compose/editor"

export function SignatureEditor({
  initial,
  onSave,
}: {
  initial: string
  onSave: (html: string) => Promise<void>
}) {
  const [html, setHtml] = useState(initial)
  const [saving, setSaving] = useState(false)
  const editor = useComposeEditor({ content: initial, onChange: setHtml, onSubmit: () => {} })

  return (
    <div className="flex flex-col gap-2">
      <div className="rounded-md border">
        <ComposeEditor editor={editor} className="[&_.ProseMirror]:min-h-20" />
        <div className="border-t px-1 py-1">
          <EditorToolbar editor={editor} />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          disabled={saving || html === initial}
          onClick={async () => {
            setSaving(true)
            try {
              await onSave(html)
            } finally {
              setSaving(false)
            }
          }}
        >
          {saving && <Spinner data-icon="inline-start" />}
          Save signature
        </Button>
        <span className="text-xs text-muted-foreground">Added to new messages and replies from this mailbox.</span>
      </div>
    </div>
  )
}
