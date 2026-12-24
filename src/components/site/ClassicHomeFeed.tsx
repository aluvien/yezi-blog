"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { FeedCard } from "@/lib/mobile-feed";
import { formatDateOnly } from "@/lib/format";
import { groupMomentImages, parseMomentImages } from "@/lib/moments";
import { parsePostTags } from "@/lib/post-tags";
import { splitMomentContent } from "@/lib/music";
import { MomentBodySegment } from "@/components/site/MomentBodySegment";
import { MusicEmbed } from "@/components/site/MusicEmbed";
import { LightboxOverlay } from "@/components/site/ImageLightbox";
import { SiteImage } from "@/components/site/SiteImage";
import { homeThumbnailSizes } from "@/lib/home-responsive-image";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";
import { momentImageCropStyle, momentImageFrameStyle, parseMomentImageCrops } from "@/lib/moment-image-crops";

function PostCard({ item }: { item: Extract<FeedCard, { type: "post" }> }) {
  const post = item.value;
  const tags = parsePostTags(post.category || "").slice(0, 3);

  return (
    <Link href={PUBLIC_ROUTES.post(post.slug)} className="list-item list-item--link classic-entry-card classic-home-feed__post">
      <div className="list-item__row">
        <div className="list-item__title-group">
          <h3 className="list-item__title">{post.title}</h3>
        </div>
      </div>
      {post.excerpt ? <p className="list-item__excerpt">{post.excerpt}</p> : null}
      <div className="meta-line meta-line--items">
        <span className="meta-line__item"><time dateTime={post.created_at}>发布于：{formatDateOnly(post.created_at)}</time></span>
        {tags.length > 0 ? <span className="meta-line__item meta-line__item--tags">{tags.map((tag) => <span className="tag" key={tag}>#{tag}</span>)}</span> : null}
      </div>
    </Link>
  );
}

function MomentCard({ item, authorName, authorAvatar, preloadSingle }: { item: Extract<FeedCard, { type: "moment" }>; authorName: string; authorAvatar?: string; preloadSingle: boolean }) {
  const moment = item.value;
  const router = useRouter();
  const images = useMemo(() => parseMomentImages(moment).slice(0, 9), [moment]);
  const imageGroups = useMemo(() => groupMomentImages(images), [images]);
  const crops = useMemo(() => parseMomentImageCrops(moment.image_crops, images), [moment.image_crops, images]);
  const segments = useMemo(() => splitMomentContent(moment.content).filter((segment) => segment.kind !== "music" || !segment.value.folded), [moment.content]);
  const positionedMusic = segments.filter(segment => segment.kind === "music");
  const contentSegments = moment.music_placement ? segments.filter(segment => segment.kind !== "music") : segments;
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const imageContent = images.length > 0 ? (
          <div className={`bit-media ${images.length === 1 ? "bit-media--single" : "bit-media--grid"}`}>
            {images.length === 1 ? (
              <button type="button" className="bit-media-item bit-media-item--single" style={crops[images[0]] ? { position: "relative", aspectRatio: String(crops[images[0]].aspectRatio ?? crops[images[0]].originalAspectRatio ?? 1), overflow: "hidden" } : undefined} onClick={() => setLightboxIndex(0)} aria-label="查看图片预览"><SiteImage src={images[0]} alt="" sizes={homeThumbnailSizes(1, crops[images[0]])} preloadMedia={preloadSingle ? "(max-width: 640px)" : undefined} {...(crops[images[0]] ? { fill: true, style: { ...momentImageCropStyle(crops[images[0]]), objectFit: "cover" as const } } : { width: 800, height: 600 })} /></button>
            ) : (
              <div className="bit-media-grid bit-media-grid--balanced">{imageGroups.flatMap((row, rowIndex) => {
                const startIndex = imageGroups.slice(0, rowIndex).reduce((sum, group) => sum + group.length, 0);
                return row.map((src, columnIndex) => {
                  const imageIndex = startIndex + columnIndex;
                  return <button key={`${src}-${imageIndex}`} type="button" className={`bit-media-item ${row.length === 3 ? "bit-media-item--third" : "bit-media-item--half"}`} style={momentImageFrameStyle(crops[src])} onClick={() => setLightboxIndex(imageIndex)} aria-label={`图片 ${imageIndex + 1}`}><SiteImage src={src} alt="" fill sizes={homeThumbnailSizes(row.length === 3 ? 3 : 2, crops[src])} style={momentImageCropStyle(crops[src])} /></button>;
                });
              })}</div>
            )}
          </div>
        ) : null;
  const destination = PUBLIC_ROUTES.moment(moment.id);

  function openMoment(event: React.MouseEvent<HTMLElement>) {
    const target = event.target;
    if (target instanceof Element && target.closest("a,button,input,textarea,select,.blog-music,.blog-video,video,.bit-media")) return;
    router.push(destination);
  }

  function openMomentFromKeyboard(event: React.KeyboardEvent<HTMLElement>) {
    if (event.target !== event.currentTarget) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    router.push(destination);
  }

  return (
    <article className="bit-card classic-home-feed__bit" id={`moment-${moment.id}`} role="link" tabIndex={0} aria-label={`查看絮语：${formatDateOnly(moment.created_at)}`} onClick={openMoment} onKeyDown={openMomentFromKeyboard}>
      <div className="classic-home-feed__bit-copy">
        <div className="bit-author">
          <div className={`avatar${authorAvatar ? " avatar--image" : " is-fallback"}`} aria-hidden="true">
            {authorAvatar ? <SiteImage src={authorAvatar} alt="" fill sizes="32px" /> : null}
            <span className="avatar-fallback">{authorName.charAt(0).toUpperCase()}</span>
          </div>
          <div className="name">
            <strong>{authorName}</strong>
            <time dateTime={moment.created_at}>{formatDateOnly(moment.created_at)}</time>
          </div>
        </div>
        {moment.music_placement === "top" && positionedMusic.map((seg, index) => seg.kind === "music" ? <MusicEmbed key={`top-${index}`} spec={seg.value} /> : null)}
      {moment.image_placement === "top" && imageContent}
      <div className="bit-body">
          {contentSegments.map((segment, index) => (
            <MomentBodySegment key={index} segment={segment} />
          ))}
        </div>
        {moment.music_placement === "bottom" && positionedMusic.map((seg, index) => seg.kind === "music" ? <MusicEmbed key={`bottom-${index}`} spec={seg.value} /> : null)}
      {moment.image_placement !== "top" && imageContent}
      </div>
      {lightboxIndex !== null ? <LightboxOverlay images={images.map((src) => ({ src, alt: "" }))} index={lightboxIndex} onIndexChange={setLightboxIndex} onClose={() => setLightboxIndex(null)} /> : null}
    </article>
  );
}

export function ClassicHomeFeed({ items, authorName, authorAvatar }: { items: FeedCard[]; authorName: string; authorAvatar?: string }) {
  const feed = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const initial = document.getElementById("home-font-start");
    // The server-rendered feed already has a pre-hydration observer. Keep it
    // in control until load; removing its rules to measure can start downloads.
    if (initial) {
      if (!initial.textContent) initial.remove();
      else window.addEventListener("load", () => initial.remove(), { once: true });
      return () => initial.remove();
    }
    if (!feed.current || !window.IntersectionObserver) return;
    const cards = Array.from(feed.current.children);
    const pending = cards.filter(card => {
      const bounds = card.getBoundingClientRect();
      return bounds.top > innerHeight + 120 || bounds.bottom < -120;
    });
    if (!pending.length) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.removeAttribute("data-defer-font");
        observer.unobserve(entry.target);
      }
    }, { rootMargin: "120px 0px" });
    for (const card of pending) {
      card.setAttribute("data-defer-font", "");
      observer.observe(card);
    }
    const release = () => {
      observer.disconnect();
      for (const card of pending) card.removeAttribute("data-defer-font");
    };
    let disposed = false;
    const loaded = () => { void document.fonts.ready.then(() => { if (!disposed) release(); }); };
    if (document.readyState === "complete") loaded();
    else window.addEventListener("load", loaded, { once: true });
    return () => {
      disposed = true;
      window.removeEventListener("load", loaded);
      release();
    };
  }, [items]);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    const loaded = () => {
      void import("@/lib/font-warmup").then(({ startFontWarmup }) => {
        if (!disposed) stop = startFontWarmup();
      }).catch(() => { /* Navigation and reading work without speculative downloads. */ });
    };
    if (document.readyState === "complete") loaded();
    else window.addEventListener("load", loaded, { once: true });
    return () => {
      disposed = true;
      window.removeEventListener("load", loaded);
      stop?.();
    };
  }, []);

  return (
    <div ref={feed} className="classic-home-feed">
      {items.map((item, index) => item.type === "post"
        ? <PostCard key={`post-${item.value.id}`} item={item} />
        : <MomentCard key={`moment-${item.value.id}`} item={item} authorName={authorName} authorAvatar={authorAvatar} preloadSingle={index === 0 && (item.value.image_placement === "top" || item.value.content.length < 200)} />)}
    </div>
  );
}
