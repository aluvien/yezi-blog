import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getPublishedNote } from "@/lib/knowledge/notes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Props = { params: Promise<{ uuid: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const note = getPublishedNote((await params).uuid);
  if (!note) return { title: "笔记不存在", robots: { index: false, follow: false } };
  return { title: note.title, alternates: { canonical: `/life/notes/${(await params).uuid}` } };
}

export default async function PublicNote({ params }: Props) {
  const note = getPublishedNote((await params).uuid);
  if (!note) notFound();
  return (
    <article className="classic-article-detail">
      <div className="article-header reader-exit-anchor">
        <h1 className="page-title">{note.title || "无标题"}</h1>
        <div className="meta-line meta-line--items">
          <span className="meta-line__item">
            <time dateTime={note.publishedAt}>{note.publishedAt.slice(0, 10)}</time>
          </span>
        </div>
      </div>
      <div className="prose classic-article-prose" dangerouslySetInnerHTML={{ __html: note.html }} />
      <p>
        <Link href="/life">← 返回小记</Link>
      </p>
    </article>
  );
}
