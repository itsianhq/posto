import { useEffect, useReducer } from "react"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import Placeholder from "@tiptap/extension-placeholder"
import { LeftToRightListBulletIcon, LeftToRightListNumberIcon, Link04Icon, QuoteUpIcon, TextBoldIcon, TextItalicIcon, TextStrikethroughIcon, TextUnderlineIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar"
import { Button } from "@/components/ui/button"

export function useComposeEditor({
  content,
  onChange,
  onSubmit,
  autofocus,
}: {
  content: string
  onChange: (html: string) => void
  onSubmit: () => void
  autofocus?: boolean
}) {
  const editor = useEditor({
    immediatelyRender: false,
    autofocus: autofocus ? "start" : false,
    extensions: [
      StarterKit.configure({
        heading: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
      }),
      Placeholder.configure({ placeholder: "Write your message…" }),
    ],
    content,
    editorProps: {
      attributes: {
        class:
          "prose-email min-h-40 px-3 py-2 text-sm leading-relaxed outline-none [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-6",
      },
      handleKeyDown: (_view, event) => {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault()
          onSubmit()
          return true
        }
        return false
      },
    },
    onUpdate: ({ editor }) => onChange(editor.isEmpty ? "" : editor.getHTML()),
  })

  useEffect(() => {
    return () => editor?.destroy()
  }, [editor])

  return editor
}

export function ComposeEditor({
  editor,
  className,
}: {
  editor: Editor | null
  className?: string
}) {
  return (
    <EditorContent
      editor={editor}
      className={cn("min-h-0 flex-1 overflow-y-auto", className)}
    />
  )
}

export function EditorToolbar({ editor }: { editor: Editor | null }) {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!editor) return
    editor.on("transaction", rerender)
    return () => {
      editor.off("transaction", rerender)
    }
  }, [editor])

  const state = editor
    ? {
        bold: editor.isActive("bold"),
        italic: editor.isActive("italic"),
        underline: editor.isActive("underline"),
        strike: editor.isActive("strike"),
        bullet: editor.isActive("bulletList"),
        ordered: editor.isActive("orderedList"),
        quote: editor.isActive("blockquote"),
        link: editor.isActive("link"),
      }
    : null
  if (!editor || !state) return null

  const tools = [
    {
      label: "Bold",
      icon: TextBoldIcon,
      active: state.bold,
      run: () => editor.chain().focus().toggleBold().run(),
    },
    {
      label: "Italic",
      icon: TextItalicIcon,
      active: state.italic,
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: "Underline",
      icon: TextUnderlineIcon,
      active: state.underline,
      run: () => editor.chain().focus().toggleUnderline().run(),
    },
    {
      label: "Strikethrough",
      icon: TextStrikethroughIcon,
      active: state.strike,
      run: () => editor.chain().focus().toggleStrike().run(),
    },
    {
      label: "Bulleted list",
      icon: LeftToRightListBulletIcon,
      active: state.bullet,
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Numbered list",
      icon: LeftToRightListNumberIcon,
      active: state.ordered,
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      label: "Quote",
      icon: QuoteUpIcon,
      active: state.quote,
      run: () => editor.chain().focus().toggleBlockquote().run(),
    },
    {
      label: "Link",
      icon: Link04Icon,
      active: state.link,
      run: () => {
        if (state.link) {
          editor.chain().focus().unsetLink().run()
          return
        }
        const url = window.prompt("Link address")
        if (url)
          editor
            .chain()
            .focus()
            .extendMarkRange("link")
            .setLink({ href: url })
            .run()
      },
    },
  ]

  return (
    <Toolbar
      aria-label="Formatting"
      className="flex flex-wrap items-center gap-0.5"
    >
      {tools.map((t) => (
        <ToolbarButton
          key={t.label}
          render={<Button type="button" variant="ghost" size="icon-sm" />}
          aria-label={t.label}
          aria-pressed={t.active}
          className={cn(t.active && "bg-muted text-foreground")}
          onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
          onClick={t.run}
        >
          <HugeiconsIcon icon={t.icon} strokeWidth={2} />
        </ToolbarButton>
      ))}
    </Toolbar>
  )
}
