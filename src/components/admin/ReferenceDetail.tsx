"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUpRight, BookOpen, FilePenLine, X } from "lucide-react";
import { deleteReferenceLibraryAction, retryReferenceParseAction } from "@/lib/actions/references";
import type { referenceEditDefaults } from "@/lib/admin/reference-management";
import { articleReferenceCoverSrc, formatArticleReferenceDate } from "@/lib/article-reference";
import { formatDate } from "@/lib/format";
import AdminReferenceSummary from "./AdminReferenceSummary";
import { ArticleReferenceArchiveActions } from "./ArticleReferenceArchiveActions";
import ReferenceCollectionEditor from "./ReferenceCollectionEditor";
import { ReferenceRowActions } from "./ReferenceSelectionControls";
import styles from "./ReferenceLibrary.module.css";

type Details = NonNullable<ReturnType<typeof referenceEditDefaults>>;

function summaryPoints(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((point): point is string => typeof point === "string" && !!point.trim()).slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

export default function ReferenceDetail({
  details,
  categories,
  tagOptions,
  topics,
  returnHref,
}: {
  details: Details;
  categories: string[];
  tagOptions: string[];
  topics: Array<{ id: number; name: string }>;
  returnHref: string;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  const { item, archive } = details;
  const points = summaryPoints(item.key_points);
  const cached = Boolean(item.archive_captured_at);
  const publishedAt = formatArticleReferenceDate(item.published_at);
  const close = () => router.replace(returnHref, { scroll: false });

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  function run(remove: boolean) {
    if (remove && !window.confirm("将这条收藏移入回收站？")) return;
    setError("");
    startTransition(async () => {
      try {
        const result = remove ? await deleteReferenceLibraryAction(item.id) : await retryReferenceParseAction(item.id);
        if (!result.ok) setError(result.error);
        else if (remove) close();
        else router.refresh();
      } catch {
        setError("操作失败，请稍后重试");
      }
    });
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="reference-detail-title"
      className={styles.drawer}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className={styles.drawerBody}>
        <header className={styles.drawerHeading}>
          <span>收藏详情</span>
          <button aria-label="关闭收藏详情" type="button" onClick={close}>
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <div className={styles.detailContent}>
          <section className={styles.detailSection}>
            {item.cover && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={articleReferenceCoverSrc(item.cover, item.url)}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                className="mb-3 max-h-44 w-full rounded-xl object-cover"
              />
            )}
            <h2 id="reference-detail-title">{item.title}</h2>
            <p>{[item.source_name, item.author, publishedAt].filter(Boolean).join(" · ")}</p>
            <p>收藏于 {formatDate(item.saved_at || item.created_at)}</p>
            <a className={styles.originalUrl} href={item.url} target="_blank" rel="noopener noreferrer">
              {item.url}
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
            {item.parse_status !== "ready" && (
              <div className={styles.parseState}>
                <span role="status">
                  {item.parse_status === "failed" ? item.parse_error || "解析网页失败" : "正在解析网页信息…"}
                </span>
                <button type="button" disabled={pending} onClick={() => run(false)}>
                  重新解析
                </button>
              </div>
            )}
            {item.description && <p>{item.description}</p>}
            <div className={styles.detailActions}>
              <Link className="admin-button admin-button-primary" href={`/admin/posts/new?referenceId=${item.id}`}>
                <FilePenLine size={16} aria-hidden="true" />
                据此写作
              </Link>
              {cached && (
                <Link className="admin-button admin-button-secondary" href={`/admin/references/${item.id}/reader`}>
                  <BookOpen size={16} aria-hidden="true" />
                  阅读缓存
                </Link>
              )}
              <ReferenceRowActions id={item.id} status={item.status} favorite={item.favorite} />
            </div>
          </section>
          <section className={styles.detailSection}>
            <h3>阅读与摘要</h3>
            {item.parse_status === "ready" && archive?.state === "failed" && (
              <p role="alert" className={styles.error}>
                缓存失败 · {archive.error}
              </p>
            )}
            {item.parse_status === "ready" && (archive?.state === "queued" || archive?.state === "running") && (
              <p role="status">正在缓存正文和图片…</p>
            )}
            {cached && <p>缓存更新于 {formatDate(item.archive_updated_at || item.archive_captured_at!)}</p>}
            <ArticleReferenceArchiveActions referenceId={item.id} url={item.url} cached={cached} variant="source" />
            {(item.summary || points.length > 0) && <AdminReferenceSummary summary={item.summary} points={points} />}
          </section>
          <ReferenceCollectionEditor details={details} categories={categories} tagOptions={tagOptions} topics={topics} />
          <div className={styles.remove}>
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <button type="button" onClick={() => run(true)} disabled={pending}>
              移入回收站
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
