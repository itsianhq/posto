import { useEffect, useReducer, useState } from "react"
import { zodResolver } from "@hookform/resolvers/zod"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import StarterKit from "@tiptap/starter-kit"
import Placeholder from "@tiptap/extension-placeholder"
import { LeftToRightListBulletIcon, LeftToRightListNumberIcon, Link04Icon, QuoteUpIcon, TextBoldIcon, TextItalicIcon, TextStrikethroughIcon, TextUnderlineIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar"
import { Controller, useForm } from "react-hook-form"
import { z } from "zod"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Field, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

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
          "prose-email min-h-40 px-3 py-2 text-sm max-md:px-4 max-md:py-3 max-md:text-base leading-relaxed outline-none [&_a]:text-primary [&_a]:underline [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground [&_ol]:list-decimal [&_ol]:pl-6 [&_p]:my-1 [&_ul]:list-disc [&_ul]:pl-6",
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

export function EditorToolbar({
  editor,
  className,
}: {
  editor: Editor | null
  className?: string
}) {
  const [linking, setLinking] = useState(false)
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
        setLinking(true)
      },
    },
  ]

  return (
    <>
      <Toolbar
        aria-label="Formatting"
        className={cn("no-scrollbar flex flex-wrap items-center gap-0.5 max-md:flex-nowrap max-md:overflow-x-auto", className)}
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
      <LinkDialog
        open={linking}
        onOpenChange={setLinking}
        onLink={(href) => {
          if (editor.state.selection.empty) {
            const mark = { type: "link", attrs: { href } }
            editor
              .chain()
              .focus()
              .insertContent({ type: "text", text: href, marks: [mark] })
              .run()
          } else editor.chain().focus().setLink({ href }).run()
        }}
      />
    </>
  )
}

const linkSchema = z.object({
  href: z
    .string()
    .trim()
    .min(1, "Enter an address.")
    // People type "example.com", which a browser would treat as a relative link.
    .transform((v) => (/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`))
    .refine((v) => /^(https?|mailto|tel):\S+$/i.test(v) && URL.canParse(v), {
      message: "That doesn't look like a link.",
    }),
})

function LinkDialog({
  open,
  onOpenChange,
  onLink,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onLink: (href: string) => void
}) {
  const form = useForm({
    resolver: zodResolver(linkSchema),
    defaultValues: { href: "" },
  })

  function handleOpenChange(next: boolean) {
    onOpenChange(next)
    if (!next) form.reset()
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-sm" initialFocus="#link-href">
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={form.handleSubmit(({ href }) => {
            handleOpenChange(false)
            onLink(href)
          })}
        >
          <DialogHeader>
            <DialogTitle>Add link</DialogTitle>
            <DialogDescription>
              Links the selected text. With nothing selected, the address is
              added to your message.
            </DialogDescription>
          </DialogHeader>
          <Controller
            name="href"
            control={form.control}
            render={({ field, fieldState }) => (
              <Field data-invalid={fieldState.invalid}>
                <FieldLabel htmlFor="link-href">Address</FieldLabel>
                <Input
                  {...field}
                  id="link-href"
                  type="url"
                  inputMode="url"
                  autoCapitalize="none"
                  placeholder="example.com"
                  aria-invalid={fieldState.invalid}
                />
                <FieldError errors={[fieldState.error]} />
              </Field>
            )}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Add link</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
