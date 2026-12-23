import { AlignCenter, AlignLeft, AlignRight, Bold, Highlighter, Italic, Link2, List, ListOrdered, Underline } from "@lucide/solid";
import { Editor } from "@tiptap/core";
import Highlight from "@tiptap/extension-highlight";
import Link from "@tiptap/extension-link";
import Placeholder from "@tiptap/extension-placeholder";
import TextAlign from "@tiptap/extension-text-align";
import UnderlineExtension from "@tiptap/extension-underline";
import StarterKit from "@tiptap/starter-kit";
import { createEffect, createSignal, type Component } from "solid-js";
import { richTextToPlainText, sanitizeRichText } from "~/lib/rich-text";

interface RichTextEditorProps {
  value: string;
  onChange: (html: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  minTextLength?: number;
  maxLength?: number;
}

export const RichTextEditor: Component<RichTextEditorProps> = (props) => {
  let editor: Editor | undefined;
  const [editorHost, setEditorHost] = createSignal<HTMLDivElement>();
  const [blockStyle, setBlockStyle] = createSignal("paragraph");
  const [toolbarState, setToolbarState] = createSignal({
    bold: false,
    italic: false,
    underline: false,
    highlight: false,
    bulletList: false,
    orderedList: false,
    link: false,
    alignLeft: true,
    alignCenter: false,
    alignRight: false,
  });

  const updateBlockStyle = (instance: Editor) => {
    if (instance.isActive("heading", { level: 2 })) {
      setBlockStyle("h2");
    } else if (instance.isActive("heading", { level: 3 })) {
      setBlockStyle("h3");
    } else {
      setBlockStyle("paragraph");
    }
    const alignCenter = instance.isActive({ textAlign: "center" });
    const alignRight = instance.isActive({ textAlign: "right" });
    setToolbarState({
      bold: instance.isActive("bold"),
      italic: instance.isActive("italic"),
      underline: instance.isActive("underline"),
      highlight: instance.isActive("highlight"),
      bulletList: instance.isActive("bulletList"),
      orderedList: instance.isActive("orderedList"),
      link: instance.isActive("link"),
      alignLeft: instance.isActive({ textAlign: "left" }) || (!alignCenter && !alignRight),
      alignCenter,
      alignRight,
    });
  };

  createEffect(
    () => editorHost(),
    (host) => {
      if (!host) return;

      editor = new Editor({
        element: host,
        content: props.value,
        extensions: [
          StarterKit.configure({
            heading: { levels: [2, 3] },
            link: false,
            underline: false,
          }),
          UnderlineExtension,
          Highlight.configure({ multicolor: false }),
          Link.configure({
            openOnClick: false,
            HTMLAttributes: { target: "_blank", rel: "noopener noreferrer" },
          }),
          TextAlign.configure({ types: ["heading", "paragraph"], defaultAlignment: "left" }),
          Placeholder.configure({ placeholder: props.placeholder ?? "" }),
        ],
        editorProps: {
          attributes: {
            class: "rich-text-editor min-h-64 max-h-[520px] overflow-y-auto p-10 text-base text-left outline-none",
            role: "textbox",
            "aria-label": props.ariaLabel ?? "Listing description",
            "aria-multiline": "true",
            "data-placeholder": props.placeholder ?? "",
          },
        },
        onUpdate: ({ editor: currentEditor }) => {
          props.onChange(sanitizeRichText(currentEditor.getHTML()));
          updateBlockStyle(currentEditor);
        },
        onSelectionUpdate: ({ editor: currentEditor }) => {
          updateBlockStyle(currentEditor);
        },
      });

      updateBlockStyle(editor);

      return () => {
        editor?.destroy();
        editor = undefined;
      };
    }
  );

  // Sync programmatic external value updates (e.g. importing a listing from Vrbo/Airbnb/Zillow)
  createEffect(
    () => props.value,
    (nextValue) => {
      if (!editor) return;
      const currentSanitized = sanitizeRichText(editor.getHTML());
      const incomingSanitized = sanitizeRichText(nextValue);
      if (currentSanitized !== incomingSanitized) {
        editor.commands.setContent(incomingSanitized, { emitUpdate: false });
        updateBlockStyle(editor);
      }
    }
  );

  const addLink = () => {
    if (!editor) return;
    const previousUrl = editor.getAttributes("link").href as string | undefined;
    const url = window.prompt("Enter a link URL:", previousUrl ?? "https://");
    if (url === null) return;

    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else if (/^(https?:\/\/|mailto:)/i.test(trimmedUrl)) {
      editor.chain().focus().extendMarkRange("link").setLink({ href: trimmedUrl }).run();
    }
  };

  const setBlock = (value: string) => {
    if (!editor) return;
    const chain = editor.chain().focus();
    if (value === "h2") chain.setHeading({ level: 2 }).run();
    else if (value === "h3") chain.setHeading({ level: 3 }).run();
    else chain.setParagraph().run();
  };

  const toolbarButton = (
    label: string,
    icon: Component<{ size?: number }>,
    action: () => void,
    active: () => boolean = () => false,
  ) => (
    <button
      type="button"
      class={["btn btn-ghost btn-sm btn-square", { "bg-base-300": active() }]}
      title={label}
      aria-label={label}
      aria-pressed={active() ? "true" : "false"}
      onMouseDown={(event) => event.preventDefault()}
      onClick={action}
    >
      {icon({ size: 18 })}
    </button>
  );

  return (
    <div class="rounded-box border border-base-300 bg-base-200 shadow-sm overflow-hidden">
      <div
        role="toolbar"
        aria-label="Description formatting"
        class="flex flex-wrap items-center gap-1 border-b border-base-300 bg-base-100 px-3 py-2"
      >
        <select
          class="select select-bordered select-sm w-36"
          aria-label="Text style"
          value={blockStyle()}
          onChange={(event) => setBlock(event.currentTarget.value)}
        >
          <option value="paragraph">Normal text</option>
          <option value="h2">Heading 2</option>
          <option value="h3">Heading 3</option>
        </select>
        <span class="mx-1 h-6 border-l border-base-300" aria-hidden="true" />
        {toolbarButton("Bold", Bold, () => editor?.chain().focus().toggleBold().run(), () => toolbarState().bold)}
        {toolbarButton("Italic", Italic, () => editor?.chain().focus().toggleItalic().run(), () => toolbarState().italic)}
        {toolbarButton("Underline", Underline, () => editor?.chain().focus().toggleUnderline().run(), () => toolbarState().underline)}
        {toolbarButton("Highlight", Highlighter, () => editor?.chain().focus().toggleHighlight().run(), () => toolbarState().highlight)}
        <span class="mx-1 h-6 border-l border-base-300" aria-hidden="true" />
        {toolbarButton("Bulleted list", List, () => editor?.chain().focus().toggleBulletList().run(), () => toolbarState().bulletList)}
        {toolbarButton("Numbered list", ListOrdered, () => editor?.chain().focus().toggleOrderedList().run(), () => toolbarState().orderedList)}
        <span class="mx-1 h-6 border-l border-base-300" aria-hidden="true" />
        {toolbarButton("Align left", AlignLeft, () => editor?.chain().focus().setTextAlign("left").run(), () => toolbarState().alignLeft)}
        {toolbarButton("Align center", AlignCenter, () => editor?.chain().focus().setTextAlign("center").run(), () => toolbarState().alignCenter)}
        {toolbarButton("Align right", AlignRight, () => editor?.chain().focus().setTextAlign("right").run(), () => toolbarState().alignRight)}
        <span class="mx-1 h-6 border-l border-base-300" aria-hidden="true" />
        {toolbarButton("Insert link", Link2, addLink, () => toolbarState().link)}
      </div>
      <div class="bg-base-200 p-4 sm:p-6">
        <div
          ref={setEditorHost}
          class="mx-auto max-w-4xl rounded-sm border border-base-300 bg-base-100 shadow-sm text-left"
        />
      </div>
      <div class="border-t border-base-300 bg-base-100 px-4 py-2 text-xs opacity-70 text-right">
        {richTextToPlainText(props.value).length}/{props.maxLength ?? 5000}
        {props.minTextLength
          ? ` · minimum ${props.minTextLength} characters`
          : ""}
      </div>
    </div>
  );
};
