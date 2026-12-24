import type { FeedCard } from "@/lib/mobile-feed";
import type { Work } from "@/lib/db/types";
import { ClassicHomeFeed } from "@/components/site/ClassicHomeFeed";
import { renderMarkdown, renderMarkdownInline } from "@/lib/markdown";

/*
 * Classic layout adapted from cxro (Copyright cxro), licensed under MIT.
 * The required source notice is retained in LICENSES/cxro-classic-theme-MIT.txt
 * and is deliberately not rendered in the public site UI.
 */

export function ClassicHome({ items, siteName, heroSrc, homeIntro, homeMore, homeSectionTitle, includeBits = true, authorName, authorAvatar }: { items: FeedCard[]; siteName: string; heroSrc?: string; homeIntro?: string; homeMore?: string; homeSectionTitle?: string; includeBits?: boolean; authorName: string; authorAvatar?: string }) {
  const hero = heroSrc?.trim();
  const intro = homeIntro?.trim();
  const more = homeMore?.trim();
  const introHtml = intro ? renderMarkdown(intro) : "";
  const moreHtml = more ? renderMarkdown(more) : "";
  const sectionTitleHtml = homeSectionTitle?.trim() ? renderMarkdownInline(homeSectionTitle.trim()) : "";
  return (
    <>
      <h1 className="sr-only">{siteName}</h1>
      {hero ? <div className="hero">
        {/* The reference theme intentionally uses a plain, cover-cropped hero image. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={hero} alt={`${siteName} theme preview`} loading="eager" />
      </div> : null}
      {introHtml || moreHtml ? <div className="intro intro--serif classic-home-markdown">
        {introHtml ? <div className="intro__lead" dangerouslySetInnerHTML={{ __html: introHtml }} /> : null}
        {moreHtml ? <div className="intro__more" dangerouslySetInnerHTML={{ __html: moreHtml }} /> : null}
      </div> : null}
      {sectionTitleHtml ? <h2 className="section-title section-title--index" dangerouslySetInnerHTML={{ __html: sectionTitleHtml }} /> : null}
      <ClassicHomeFeed items={includeBits ? items : items.filter((item) => item.type === "post")} authorName={authorName} authorAvatar={authorAvatar} />
    </>
  );
}

/** 目标主题的小记是目录 + Markdown 正文；作品数据沿用本站原有内容。 */
export function ClassicMemoPage({ works }: { works: Work[] }) {
  return (
    <>
      <div className="page-header reader-exit-anchor">
        <h1 className="page-title">生活小记</h1>
        <span className="page-subtitle">不曾虚度的光</span>
      </div>
      <div className="intro prose">时间流经我们，如同风穿过回廊。总有一些片刻，携带着特别的气息或光亮，短暂停留后便消散。为它们留下一份文字备份，是抵抗遗忘最温柔的方式。</div>
      <nav className="memo-toc" aria-label="目录">
        <details open>
          <summary>目录</summary>
          <ul className="toc-items">
            {works.map((work, index) => <li key={work.id}><a href={`#work-${work.id}`}><span className="toc-num">{index + 1}</span><span>{work.title}</span></a></li>)}
          </ul>
        </details>
      </nav>
      <div className="memo-content prose">
        <h2>片刻与记录</h2>
        {works.length === 0 ? <p>还没有可留存的记录。</p> : works.map((work, index) => (
          <section key={work.id} id={`work-${work.id}`}>
            <h3 data-num={index + 1}>{work.link ? <a href={work.link} target="_blank" rel="noopener noreferrer">{work.title} <span aria-hidden="true">↗</span></a> : work.title}</h3>
            {work.description ? <p>{work.description}</p> : null}
          </section>
        ))}
      </div>
    </>
  );
}
