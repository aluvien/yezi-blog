import Link from "next/link";
import { requireAdmin } from "@/lib/auth";
import { listExcerpts } from "@/lib/admin/reading";
import ReaderExcerptActions from "./ReaderExcerptActions";
import styles from "./Reader.module.css";

export default async function ReaderExcerpts({ query = "", page = 1 }: { query?: string; page?: number }) {
  await requireAdmin();
  const result = listExcerpts(query, page);
  const href = (p: number) => `/admin/knowledge?tab=excerpts${query ? `&q=${encodeURIComponent(query)}` : ""}&page=${p}`;
  return (
    <section aria-label="划线与批注">
      <h2>摘录</h2>
      {!result.items.length && <p>没有找到摘录。阅读收藏时选中文字即可添加。</p>}
      {result.items.map((item) => (
        <article key={item.id} className={styles.excerpt}>
          <p className={styles.muted}>
            {item.title || "无标题"} · {item.createdAt.slice(0, 10)}
          </p>
          <blockquote>{item.quote}</blockquote>
          {item.note && <p>{item.note}</p>}
          <nav aria-label="摘录操作">
            <Link href={`${href(result.page)}&ref=${item.referenceId}&annotation=${item.id}`}>查看原文</Link>
            <Link href={`/admin/posts/new?referenceId=${item.referenceId}&excerpt=${item.id}`}>用于写作</Link>
            <ReaderExcerptActions id={item.id} />
          </nav>
        </article>
      ))}
      <nav className={styles.actions} aria-label="摘录分页">
        {result.page > 1 && <Link href={href(result.page - 1)}>上一页</Link>}
        <span>第 {result.page} 页</span>
        {result.hasMore && <Link href={href(result.page + 1)}>下一页</Link>}
      </nav>
    </section>
  );
}
