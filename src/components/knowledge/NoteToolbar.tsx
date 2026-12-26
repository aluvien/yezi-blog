"use client";

import { useEditorState, type Editor } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import {
  Bold,
  CheckSquare,
  Code,
  CodeXml,
  Heading1,
  Heading2,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  MoreHorizontal,
  Quote,
  Redo2,
  Strikethrough,
  Table2,
  Underline,
  Undo2,
  Unlink,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import styles from "./NoteEditor.module.css";

type Tool = {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  disabled?: boolean;
  run: () => void;
};

function ToolButton({ tool }: { tool: Tool }) {
  const Icon = tool.icon;
  return (
    <button
      type="button"
      aria-label={tool.label}
      title={tool.label}
      aria-pressed={tool.active}
      disabled={tool.disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={tool.run}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
}

export default function NoteToolbar({
  editor,
  onLink,
  onImage,
  disabled,
}: {
  editor: Editor;
  onLink: () => void;
  onImage: (file: File) => void;
  disabled: boolean;
}) {
  const image = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const active = useEditorState({
    editor,
    selector: ({ editor: current }) => ({
      bold: current.isActive("bold"),
      italic: current.isActive("italic"),
      strike: current.isActive("strike"),
      code: current.isActive("code"),
      underline: current.isActive("underline"),
      link: current.isActive("link"),
      h1: current.isActive("heading", { level: 1 }),
      h2: current.isActive("heading", { level: 2 }),
      list: current.isActive("bulletList"),
      ordered: current.isActive("orderedList"),
      quote: current.isActive("blockquote"),
      task: current.isActive("taskList"),
      block: current.isActive("codeBlock"),
      table: current.isActive("table"),
      undo: current.can().undo(),
      redo: current.can().redo(),
    }),
  });

  useEffect(() => {
    if (!expanded) return;
    const outside = (event: PointerEvent) => {
      if (!menu.current?.contains(event.target as Node)) setExpanded(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setExpanded(false);
        menu.current?.querySelector("button")?.focus();
        event.stopPropagation();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape, true);
    };
  }, [expanded]);

  const chain = () => editor.chain().focus();
  const inline: Tool[] = [
    { label: "加粗", icon: Bold, active: active.bold, run: () => chain().toggleBold().run() },
    { label: "斜体", icon: Italic, active: active.italic, run: () => chain().toggleItalic().run() },
    { label: "链接", icon: Link2, active: active.link, run: onLink },
    { label: "行内代码", icon: Code, active: active.code, run: () => chain().toggleCode().run() },
  ];
  const primary: Tool[] = [
    { label: "一级标题", icon: Heading1, active: active.h1, run: () => chain().toggleHeading({ level: 1 }).run() },
    inline[0],
    { label: "无序列表", icon: List, active: active.list, run: () => chain().toggleBulletList().run() },
    { label: "待办列表", icon: CheckSquare, active: active.task, run: () => chain().toggleTaskList().run() },
    inline[2],
  ];
  const extra: Tool[] = [
    { label: "二级标题", icon: Heading2, active: active.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
    inline[1],
    { label: "有序列表", icon: ListOrdered, active: active.ordered, run: () => chain().toggleOrderedList().run() },
    { label: "引用", icon: Quote, active: active.quote, run: () => chain().toggleBlockquote().run() },
    { label: "删除线", icon: Strikethrough, active: active.strike, run: () => chain().toggleStrike().run() },
    { label: "下划线", icon: Underline, active: active.underline, run: () => chain().toggleUnderline().run() },
    inline[3],
    { label: "代码块", icon: CodeXml, active: active.block, run: () => chain().toggleCodeBlock().run() },
    {
      label: "插入表格",
      icon: Table2,
      run: () => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    { label: "撤销", icon: Undo2, disabled: !active.undo, run: () => chain().undo().run() },
    { label: "重做", icon: Redo2, disabled: !active.redo, run: () => chain().redo().run() },
  ];
  return (
    <>
      <div className={styles.toolbar} role="group" aria-label="笔记排版">
        {primary.map((tool) => (
          <ToolButton key={tool.label} tool={{ ...tool, disabled }} />
        ))}
        <button
          type="button"
          aria-label="插入图片"
          title="插入图片"
          disabled={disabled}
          onClick={() => image.current?.click()}
        >
          <ImagePlus size={17} aria-hidden="true" />
        </button>
        <input
          ref={image}
          type="file"
          hidden
          accept="image/png,image/jpeg,image/webp,image/gif"
          onChange={(event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file) onImage(file);
          }}
        />
        <div ref={menu} className={styles.more}>
          <button
            type="button"
            aria-label="更多格式"
            aria-expanded={expanded}
            disabled={disabled}
            onClick={() => setExpanded(!expanded)}
          >
            <MoreHorizontal size={19} aria-hidden="true" />
          </button>
          {expanded && (
            <div className={styles.choices}>
              {extra.map((tool) => (
                <button
                  type="button"
                  key={tool.label}
                  aria-pressed={tool.active}
                  disabled={tool.disabled}
                  onClick={() => {
                    setExpanded(false);
                    tool.run();
                  }}
                >
                  <tool.icon size={16} aria-hidden="true" />
                  {tool.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
      {active.table && (
        <div className={styles.tableTools} role="group" aria-label="表格操作">
          <button type="button" onClick={() => chain().addRowAfter().run()}>
            加行
          </button>
          <button type="button" onClick={() => chain().addColumnAfter().run()}>
            加列
          </button>
          <button type="button" onClick={() => chain().deleteRow().run()}>
            删行
          </button>
          <button type="button" onClick={() => chain().deleteColumn().run()}>
            删列
          </button>
          <button type="button" onClick={() => chain().deleteTable().run()}>
            删除表格
          </button>
        </div>
      )}
      <BubbleMenu editor={editor} options={{ placement: "top", offset: 8 }} className={styles.bubble}>
        {inline.map((tool) => (
          <ToolButton key={tool.label} tool={tool} />
        ))}
        {active.link && (
          <ToolButton
            tool={{ label: "取消链接", icon: Unlink, run: () => chain().extendMarkRange("link").unsetLink().run() }}
          />
        )}
      </BubbleMenu>
    </>
  );
}
