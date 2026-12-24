"use client";

import Link from "next/link";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";

type Entry = { id: number; slug: string; title: string; year: string; date: string; tags: string[] };

// 保留服务端首屏 HTML，水合时复用紧凑的条目数据，避免为每行重复传输整棵组件树。
export function ClassicArchiveList({ entries }: { entries: Entry[] }) {
  const years = new Map<string, Entry[]>();
  for (const entry of entries) {
    const group = years.get(entry.year);
    if (group) group.push(entry);
    else years.set(entry.year, [entry]);
  }
  return Array.from(years, ([year, posts]) => (
    <section key={year} data-entry-section>
      <h2 className="archive-year">{year}</h2>
      <div className="archive-list">
        {posts.map(({ id, title, slug, date, tags }) => (
          <div className="archive-row" key={id} data-entry-item data-search={`${title} ${tags.join(" ")}`} data-slug={slug}>
            <div className="archive-title"><Link href={PUBLIC_ROUTES.post(slug)}>{title}</Link></div>
            <div className="archive-meta">
              <div className="archive-date"><span className="archive-date-md">{date.slice(5)}</span><span className="archive-date-full">{date}</span></div>
              {tags.length > 0 && <div className="archive-tag">
                {tags.map(tag => <Link className="tag" href={PUBLIC_ROUTES.tag(tag)} key={tag}>#{tag}</Link>)}
              </div>}
            </div>
          </div>
        ))}
      </div>
    </section>
  ));
}
