import Link from "next/link";
import { listArchivePosts } from "@/lib/db";
import { formatDateOnly } from "@/lib/format";
import { parsePostTags } from "@/lib/post-tags";
import { getCachedPublishedTags } from "@/lib/server-data";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";
import { ClassicArchiveList } from "./ClassicArchiveList";
import { ClassicEntrySearch } from "./ClassicEntrySearch";
import { ClassicEntryTags } from "./ClassicEntryTags";

export function ClassicArchive({ tag }: { tag?: string }) {
  const tags = getCachedPublishedTags(100);
  // 日期与原有服务端时区保持一致。只传列表实际展示的数据，保留全部标题供即时搜索。
  const entries = listArchivePosts(tag).map(post => ({
    id: post.id,
    slug: post.slug,
    title: post.title,
    year: post.created_at.slice(0, 4),
    date: formatDateOnly(post.created_at),
    tags: parsePostTags(post.tags || post.category || "").slice(0, 3),
  }));
  return (
    <>
      <div className="entry-filters" data-entry-filters>
        <div className="page-header page-header--with-search">
          <div className="page-heading">
            <div className="page-title-row">
              <h1 className="page-title">归档</h1>
              {tag && <strong className="entry-tag-current__pill entry-tag-current__pill--inline">#{tag}</strong>}
            </div>
            <span className="page-subtitle page-subtitle--entry-filters">
              <span className="page-subtitle__text">共 {entries.length} 篇内容</span>
              {tag ? (
                <>
                  <ClassicEntryTags tags={tags} activeTag={tag} triggerLabel="切换标签" dialogId="tag-archive-tags" />
                  <Link className="page-subtitle__link page-subtitle__item page-subtitle__item--tag-clear" href={PUBLIC_ROUTES.archives}>清除筛选</Link>
                </>
              ) : (
                <>
                  <Link className="page-subtitle__link page-subtitle__item" href={PUBLIC_ROUTES.archivesRss}>RSS</Link>
                  <ClassicEntryTags tags={tags} />
                </>
              )}
            </span>
          </div>
          <div className="page-actions"><ClassicEntrySearch label="归档" /></div>
        </div>
      </div>
      {tag && !entries.length
        ? <p>这个标签下暂时没有文章。</p>
        : <div id="classic-entry-list"><ClassicArchiveList entries={entries} /></div>}
    </>
  );
}
