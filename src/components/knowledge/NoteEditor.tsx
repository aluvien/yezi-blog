"use client";

import { EditorContent, useEditor, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { TableKit } from "@tiptap/extension-table";
import { TaskList } from "@tiptap/extension-task-list";
import { TaskItem } from "@tiptap/extension-task-item";
import { Image } from "@tiptap/extension-image";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, History, LockKeyhole, Trash2, X } from "lucide-react";
import {
  deleteNote,
  findLinks,
  getNote,
  noteHistory,
  previewNote,
  publishNote,
  saveNote,
} from "@/lib/knowledge/note-actions";
import type { NoteData, NoteInput, NoteResult } from "@/lib/knowledge/types";
import NoteToolbar from "./NoteToolbar";
import styles from "./NoteEditor.module.css";

type Props = { uuid?: string; onClose?: () => void; onCreated?: (uuid: string) => void };
type Panel = "preview" | "history" | "restore" | "delete" | "withdraw" | "link" | "conflict" | "article";
const blank: NoteData = {
  title: "",
  doc: "",
  markdown: "",
  tags: [],
  version: 0,
  id: 0,
  uuid: "",
  published: false,
  updatedAt: "",
};
const mediaPath = /^\/api\/knowledge\/media\/[a-f0-9-]{36}$/;
const extensions = [
  StarterKit.configure({
    link: { openOnClick: false, autolink: true, defaultProtocol: "https", markdownLinks: true },
  }),
  Markdown,
  TableKit.configure({ table: { resizable: false } }),
  TaskList,
  TaskItem.configure({ nested: true }),
  Image.configure({ allowBase64: false }),
];

function documentOf(note: NoteData): { content: JSONContent | string; contentType: "json" | "markdown" } {
  if (note.doc) {
    try {
      const doc = JSON.parse(note.doc) as JSONContent;
      if (doc.type === "doc") return { content: doc, contentType: "json" };
    } catch {
      // Older imports may only have the Markdown representation.
    }
  }
  return { content: note.markdown, contentType: "markdown" };
}

function setDocument(editor: Editor, note: NoteData) {
  const { content, contentType } = documentOf(note);
  editor.commands.setContent(content, { contentType, emitUpdate: false });
}

function linkHref(value: string) {
  const text = value.trim();
  const item = text.match(/^\/(?:life\?view=mine&|admin\/knowledge\?)item=([a-f0-9-]{36})$/);
  if (item) return `/admin/knowledge?item=${item[1]}`;
  try {
    const url = new URL(text);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    return "";
  }
  return "";
}

function LinkForm({ editor, close }: { editor: Editor; close: () => void }) {
  const [value, setValue] = useState(String(editor.getAttributes("link").href || ""));
  const [results, setResults] = useState<Awaited<ReturnType<typeof findLinks>>>([]);
  const [error, setError] = useState("");
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const query = value.trim();
    if (!query || /^(https?:|\/)/i.test(query)) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setSearching(true);
      void findLinks(query)
        .then((items) => {
          if (!cancelled) setResults(items);
        })
        .catch(() => {
          if (!cancelled) setError("搜索失败，请稍后重试。");
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [value]);

  function insert(href: string, title: string) {
    if (!href) {
      setError("请输入完整的网址，或从搜索结果中选择一条知识。");
      return;
    }
    close();
    const chain = editor.chain().focus();
    if (editor.state.selection.empty && !editor.isActive("link")) {
      chain.insertContent({ type: "text", text: title, marks: [{ type: "link", attrs: { href } }] }).run();
    } else {
      chain.extendMarkRange("link").setLink({ href }).run();
    }
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        insert(linkHref(value), value.trim());
      }}
    >
      <label className={styles.field}>
        网址或知识标题
        <input
          value={value}
          placeholder="粘贴网址，或搜索已有知识"
          onChange={(event) => {
            setValue(event.target.value);
            setError("");
            setResults([]);
            setSearching(false);
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {searching && <p role="status">搜索中…</p>}
      {results.length > 0 && (
        <ul className={styles.results}>
          {results.map((item) => (
            <li key={item.uuid}>
              <button type="button" onClick={() => insert("/admin/knowledge?item=" + item.uuid, item.title || "无标题")}>
                {item.title || "无标题"}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.actions}>
        {editor.isActive("link") && (
          <button
            type="button"
            onClick={() => {
              close();
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
            }}
          >
            移除链接
          </button>
        )}
        <button className={styles.primary} type="submit" disabled={!value.trim()}>
          插入链接
        </button>
      </div>
    </form>
  );
}

function NoteSurface({
  initial,
  onClose,
  onCreated,
}: {
  initial: NoteData;
  onClose: () => void;
  onCreated?: Props["onCreated"];
}) {
  const [note, setNote] = useState(initial);
  const [title, setTitle] = useState(initial.title);
  const [tags, setTags] = useState(initial.tags.join("，"));
  const [status, setStatus] = useState(initial.uuid ? "已保存" : "新笔记");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [imageBusy, setImageBusy] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [preview, setPreview] = useState("");
  const [history, setHistory] = useState<NoteData[]>([]);
  const [revision, setRevision] = useState<NoteData | null>(null);
  const [conflict, setConflict] = useState(false);
  const modal = useRef<HTMLDialogElement>(null);
  const saved = useRef(initial);
  const fields = useRef({ title: initial.title, tags: initial.tags.join("，") });
  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<Promise<boolean> | null>(null);
  const changed = useRef(false);
  const blocked = useRef(false);
  const mounted = useRef(true);
  const lastEditor = useRef<Editor | null>(null);
  const uploading = useRef(false);

  function accept(result: NoteResult) {
    if (!result.ok) {
      setError(result.error);
      setStatus("保存失败");
      if (result.conflict) {
        blocked.current = true;
        setConflict(true);
        setPanel("conflict");
      }
      return false;
    }
    const created = !saved.current.uuid;
    saved.current = result.note;
    setNote(result.note);
    setError("");
    setStatus(changed.current ? "有未保存的修改" : "已保存");
    if (created && mounted.current) {
      if (!fields.current.title.trim() && !changed.current) {
        fields.current.title = result.note.title;
        setTitle(result.note.title);
      }
      const url = new URL(window.location.href);
      if (url.searchParams.get("new") !== "note") return true;
      url.searchParams.delete("new");
      url.searchParams.set("item", result.note.uuid);
      window.history.replaceState(null, "", url);
      onCreated?.(result.note.uuid);
    }
    return true;
  }

  function snapshot(current: Editor): NoteInput {
    const { uuid, version } = saved.current;
    return {
      ...(uuid ? { uuid, version } : {}),
      title: fields.current.title.trim(),
      tags: [
        ...new Set(
          fields.current.tags
            .split(/[,，\n]/)
            .map((value) => value.trim())
            .filter(Boolean),
        ),
      ],
      markdown: current.getMarkdown(),
      doc: JSON.stringify(current.getJSON()),
    };
  }

  async function flush(current: Editor): Promise<boolean> {
    window.clearTimeout(timer.current);
    if (blocked.current) {
      if (mounted.current) setPanel("conflict");
      return false;
    }
    if (pending.current) {
      if (!(await pending.current)) return false;
      return flush(current);
    }
    if (!changed.current) return true;
    const input = snapshot(current);
    if (!input.uuid && !input.title && !input.markdown.trim()) {
      setStatus("新笔记");
      changed.current = false;
      return true;
    }
    changed.current = false;
    setStatus("正在保存…");
    const request = saveNote(input)
      .then(accept)
      .catch(() => {
        setError("保存失败，请检查网络和登录状态后重试。");
        setStatus("保存失败");
        return false;
      })
      .finally(() => {
        pending.current = null;
      });
    pending.current = request;
    const ok = await request;
    if (!ok) changed.current = true;
    return ok;
  }

  function change(current: Editor) {
    changed.current = true;
    if (blocked.current) return;
    setStatus("有未保存的修改");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(current), 1200);
  }

  const initialDocument = useMemo(() => documentOf(initial), [initial]);
  const editor = useEditor({
    immediatelyRender: false,
    extensions,
    ...initialDocument,
    editorProps: {
      attributes: {
        class: styles.document,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "笔记正文",
        "data-placeholder": "写下你的想法…",
      },
      handlePaste: (_view, event) => {
        const clipboard = event.clipboardData;
        const image = Array.from(clipboard?.files ?? []).find((file) => file.type.startsWith("image/"));
        if (image) {
          void insertImage(image);
          return true;
        }
        const text = clipboard?.getData("text/plain") ?? "";
        if (!text || !lastEditor.current || lastEditor.current.isActive("codeBlock")) return false;
        const markdown = /^(?:#{1,6}\s|[-*+]\s|\d+\.\s|>\s|~~~|```)|\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\//m.test(text);
        if (!markdown || clipboard?.getData("text/html")) return false;
        return lastEditor.current.commands.insertContent(text, { contentType: "markdown" });
      },
    },
    onUpdate: ({ editor: current }) => change(current),
  });

  const flushLatest = useEffectEvent((current: Editor) => flush(current));

  useEffect(() => {
    lastEditor.current = editor;
    mounted.current = true;
    const unload = (event: BeforeUnloadEvent) => {
      if (changed.current || pending.current || uploading.current) event.preventDefault();
    };
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s" && editor) {
        event.preventDefault();
        void flushLatest(editor);
      }
    };
    window.addEventListener("beforeunload", unload);
    window.addEventListener("keydown", shortcut);
    return () => {
      mounted.current = false;
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener("keydown", shortcut);
      window.clearTimeout(timer.current);
      if (editor && changed.current && !blocked.current) void flushLatest(editor);
    };
  }, [editor]);

  useEffect(() => {
    const dialog = modal.current;
    if (panel && dialog && !dialog.open) dialog.showModal();
    if (panel === "link") dialog?.querySelector("input")?.focus();
    if (!panel && dialog?.open) dialog.close();
  }, [panel]);

  async function insertImage(file: File) {
    const current = lastEditor.current;
    if (!current || uploading.current) return;
    if (file.size > 20 * 1024 * 1024) {
      setError("图片不能超过 20 MB。");
      return;
    }
    uploading.current = true;
    setImageBusy(true);
    setBusy(true);
    setError("");
    current.setEditable(false, false);
    try {
      const data = new FormData();
      data.append("file", file);
      const response = await fetch("/api/knowledge/media", {
        method: "POST",
        body: data,
        headers: { "x-yezi-csrf": "1" },
      });
      const result = await response.json();
      if (!response.ok || !mediaPath.test(result.url)) throw new Error(result.error || "图片上传失败");
      current.chain().focus().setImage({ src: result.url, alt: file.name }).run();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "图片上传失败，请重试。");
    } finally {
      uploading.current = false;
      setImageBusy(false);
      setBusy(false);
      if (!current.isDestroyed) current.setEditable(true, false);
    }
  }

  async function prepare(which: Panel | "close") {
    if (!editor || busy) return;
    if (which === "close" && blocked.current) {
      setPanel("conflict");
      return;
    }
    setBusy(true);
    setError("");
    editor.setEditable(false, false);
    try {
      if (!(await flush(editor))) return;
      const { uuid, markdown } = saved.current;
      if (which === "close") {
        onClose();
        return;
      }
      if (!uuid) {
        setError("请先写下笔记内容。");
        return;
      }
      if (which === "history") setHistory(await noteHistory(uuid));
      if (which === "preview") setPreview(await previewNote(markdown));
      setPanel(which);
    } catch {
      setError("暂时无法读取笔记，请重试。");
    } finally {
      setBusy(false);
      if (!editor.isDestroyed) editor.setEditable(true, false);
    }
  }

  async function apply() {
    if (!editor || busy) return;
    setBusy(true);
    setError("");
    const { uuid, version } = saved.current;
    try {
      if (panel === "delete") {
        if (!(await deleteNote(uuid, version))) {
          setError("笔记已变更或删除，请重新打开后再试。");
          return;
        }
        setPanel(null);
        onClose();
        return;
      }
      if (panel === "preview" || panel === "withdraw") {
        if (!accept(await publishNote(uuid, version, panel === "preview"))) return;
      }
      if (panel === "conflict" || panel === "restore") {
        const target = panel === "conflict" ? await getNote(uuid) : revision;
        if (!target) {
          setError("找不到该版本，请检查笔记是否已删除。");
          return;
        }
        const restoring = panel === "restore";
        if (!restoring) {
          saved.current = target;
          setNote(target);
          blocked.current = false;
          setConflict(false);
          changed.current = false;
        }
        fields.current = { title: target.title, tags: target.tags.join("，") };
        setTitle(fields.current.title);
        setTags(fields.current.tags);
        setDocument(editor, target);
        setStatus("已保存");
        if (restoring) {
          changed.current = true;
          if (!(await flush(editor))) return;
        }
      }
      setPanel(null);
    } catch {
      setError("操作未完成，请检查网络后重试。");
    } finally {
      setBusy(false);
    }
  }

  function download() {
    if (!editor) return;
    const current = snapshot(editor);
    const link = document.createElement("a");
    link.download = (current.title.replace(/[\\/:*?"<>|]/g, "_") || "无标题") + ".md";
    link.href = URL.createObjectURL(new Blob([current.markdown], { type: "text/markdown;charset=utf-8" }));
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  if (!editor) return <p role="status">正在加载编辑器…</p>;
  const modalTitle = {
    history: "历史版本",
    restore: "恢复至此版本",
    preview: "访客预览",
    withdraw: "撤回公开笔记",
    delete: "移入回收站",
    conflict: "发现另一设备的修改",
    link: "插入链接",
    article: "转为文章草稿",
  };
  const close = () => setPanel(null);
  return (
    <section className={styles.note} aria-label="笔记编辑器">
      <div className={styles.header}>
        <button type="button" onClick={() => void prepare("close")} disabled={busy}>
          <ArrowLeft size={17} aria-hidden="true" />
          返回
        </button>
        <span className={styles.visibility}>
          {!note.published && <LockKeyhole size={14} aria-hidden="true" />}
          {note.published ? (
            <>
              <a href={"/life/notes/" + note.uuid} target="_blank" rel="noopener noreferrer">
                已公开
              </a>
              <span>修改仅自己可见</span>
            </>
          ) : (
            "仅自己"
          )}
        </span>
        <button
          type="button"
          className={styles.primary}
          disabled={busy || conflict}
          onClick={() => void prepare("preview")}
        >
          {note.published ? "更新公开版" : "预览并公开"}
        </button>
      </div>
      <input
        className={styles.title}
        aria-label="笔记标题"
        placeholder="无标题"
        value={title}
        maxLength={200}
        disabled={busy}
        onChange={(event) => {
          fields.current.title = event.target.value;
          setTitle(event.target.value);
          change(editor);
        }}
      />
      <input
        className={styles.tags}
        aria-label="笔记标签"
        placeholder="添加标签，用逗号分隔"
        value={tags}
        disabled={busy}
        onChange={(event) => {
          fields.current.tags = event.target.value;
          setTags(event.target.value);
          change(editor);
        }}
      />
      <NoteToolbar
        editor={editor}
        onLink={() => setPanel("link")}
        onImage={(file) => void insertImage(file)}
        disabled={busy}
      />
      <EditorContent editor={editor} />
      <div className={styles.footer}>
        <span role="status">{imageBusy ? "上传图片中…" : status}</span>
        {conflict ? (
          <button type="button" onClick={() => setPanel("conflict")}>
            处理冲突
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={() => void flush(editor)}>
            <Check size={15} aria-hidden="true" />
            保存
          </button>
        )}
        <button type="button" disabled={busy || !note.uuid} onClick={() => void prepare("history")}>
          <History size={15} aria-hidden="true" />
          历史
        </button>
        <button type="button" onClick={download}>
          导出 Markdown
        </button>
        <button type="button" disabled={busy || conflict} onClick={() => void prepare("article")}>
          转文章
        </button>
        {note.published && (
          <button type="button" disabled={busy} onClick={() => void prepare("withdraw")}>
            撤回公开
          </button>
        )}
        <button
          type="button"
          aria-label="删除笔记"
          title="删除笔记"
          disabled={busy || !note.uuid}
          onClick={() => void prepare("delete")}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      </div>
      {error && !panel && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <dialog
        ref={modal}
        className={styles.dialog}
        aria-labelledby="note-panel-title"
        onCancel={(event) => {
          if (busy) event.preventDefault();
          else close();
        }}
      >
        {panel && (
          <>
            <div className={styles.header}>
              <h2 id="note-panel-title">{modalTitle[panel]}</h2>
              <button type="button" aria-label="关闭" disabled={busy} onClick={close}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            {panel === "link" && <LinkForm editor={editor} close={close} />}
            {panel === "preview" && (
              <article className={styles.preview}>
                <p>确认后，访客可查看以下正文和图片。知识库内部链接只显示文字。</p>
                <h1>{note.title || "无标题"}</h1>
                <div className={styles.document} dangerouslySetInnerHTML={{ __html: preview }} />
              </article>
            )}
            {panel === "history" && (
              <ul className={styles.results}>
                {history.length === 0 && <li>暂无历史版本</li>}
                {history.map((item) => (
                  <li key={item.version}>
                    <span>
                      {new Date(item.updatedAt).toLocaleString("zh-CN")} · {item.title || "无标题"}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setRevision(item);
                        setPanel("restore");
                      }}
                    >
                      查看
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {panel === "restore" && revision && (
              <>
                <p>恢复后将保存为新版本，访客仍看到原来的公开版本。</p>
                <h3>{revision.title || "无标题"}</h3>
                <pre className={styles.source}>{revision.markdown}</pre>
              </>
            )}
            {panel === "delete" && <p>笔记将移入回收站。{note.published && "访客将无法再查看这篇笔记。"}</p>}
            {panel === "withdraw" && <p>撤回后，访客将无法通过小记或分享链接查看这篇笔记。</p>}
            {panel === "conflict" && (
              <p>服务器上的笔记已有新版本。请先导出当前修改，再加载服务器版本。加载会替换编辑框里的内容。</p>
            )}
            {panel === "article" && (
              <p>将标题和正文带入文章编辑器。私人图片会替换为待补图片的提示，知识库内部链接保留文字。</p>
            )}
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            {panel !== "link" && panel !== "history" && (
              <div className={styles.actions}>
                <button type="button" disabled={busy} onClick={close}>
                  取消
                </button>
                {panel === "conflict" && (
                  <button type="button" onClick={download}>
                    导出当前修改
                  </button>
                )}
                {panel === "article" ? (
                  <a className={styles.primary} href={"/admin/posts/new?note=" + note.uuid}>
                    打开文章编辑器
                  </a>
                ) : (
                  <button type="button" className={styles.primary} disabled={busy} onClick={() => void apply()}>
                    {
                      {
                        preview: "确认公开",
                        restore: "确认恢复",
                        withdraw: "确认撤回",
                        delete: "确认删除",
                        conflict: "加载服务器版本",
                      }[panel]
                    }
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </dialog>
    </section>
  );
}

export default function NoteEditor({ uuid, onClose, onCreated }: Props) {
  const router = useRouter();
  const [data, setData] = useState<NoteData | null | undefined>(uuid ? undefined : blank);
  const [attempt, setAttempt] = useState(0);
  const close =
    onClose ||
    (() => {
      const url = new URL(window.location.href);
      url.searchParams.delete("item");
      url.searchParams.delete("new");
      router.replace(url.pathname + url.search);
      router.refresh();
    });
  useEffect(() => {
    if (!uuid) return;
    let cancelled = false;
    void getNote(uuid)
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => {
        if (!cancelled) setData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [uuid, attempt]);
  if (data === undefined) return <p role="status">正在读取笔记…</p>;
  if (data === null) {
    return (
      <div className={styles.note}>
        <p role="alert">无法读取笔记，请检查登录状态或确认笔记是否已删除。</p>
        <button
          type="button"
          onClick={() => {
            setData(undefined);
            setAttempt(attempt + 1);
          }}
        >
          重新读取
        </button>
        <button type="button" onClick={close}>
          返回
        </button>
      </div>
    );
  }
  return <NoteSurface initial={data} onClose={close} onCreated={onCreated} />;
}
