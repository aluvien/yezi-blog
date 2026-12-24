"use client";

import { useEffect, useMemo, useState } from "react";
import { ClassicBitsToolbar } from "@/components/site/ClassicBitsToolbar";
import { Comments, type CommentItem } from "@/components/site/Comments";
import { useMomentFeed } from "@/components/site/useMomentFeed";
import type { MomentFeedPage } from "@/lib/moment-feed";
import type { Moment } from "@/lib/db";
import { groupMomentImages, parseMomentImages, parseMomentTags } from "@/lib/moments";
import { foldedMomentMusic, splitMomentContent } from "@/lib/music";
import { formatDate } from "@/lib/format";
import { parsePostTags } from "@/lib/post-tags";
import { MomentBodySegment } from "@/components/site/MomentBodySegment";
import { MusicEmbed } from "@/components/site/MusicEmbed";
import { MomentLocation } from "@/components/site/MomentLocation";
import { LightboxOverlay } from "@/components/site/ImageLightbox";
import { SiteImage } from "@/components/site/SiteImage";
import { parseMomentImageCrops, momentImageCropStyle } from "@/lib/moment-image-crops";

type CardOptions = {
  authorName: string;
  authorAvatar?: string;
  authorAvatarNoBorder: boolean;
  showComments: boolean;
  isAuthorized: boolean;
};

export function ClassicBitsList({ initial, years, ...options }: CardOptions & { initial: MomentFeedPage; years: string[] }) {
  const { page, list, filter, changeFilter, failed, retry } = useMomentFeed(initial);
  return (
    <>
      <ClassicBitsToolbar years={years} count={page.total} isAuthorized={options.isAuthorized} filter={filter} onFilter={changeFilter} />
      <div id="bits-list" ref={list}>
        {page.items.map((moment, index) => (
          <ClassicBitCard key={moment.id} moment={moment} prioritize={index === 0} commentCount={moment.commentCount} {...options} />
        ))}
      </div>
      {failed && <button type="button" onClick={retry}>加载失败，点击重试</button>}
    </>
  );
}

function MomentComments({ id, authorName, authorAvatar, authorAvatarNoBorder, isAuthorized }: Omit<CardOptions, "showComments"> & { id: number }) {
  const [comments, setComments] = useState<CommentItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  function reload() {
    setFailed(false);
    setRevision(value => value + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    // Strict Mode can discard the first mount before this microtask runs.
    queueMicrotask(async () => {
      if (controller.signal.aborted) return;
      try {
        const response = await fetch(`/api/moments/${id}/comments`, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error("无法读取评论");
        const data: CommentItem[] = await response.json();
        if (!controller.signal.aborted) setComments(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    });
    return () => controller.abort();
  }, [id, revision]);

  if (failed) return <button type="button" onClick={reload}>评论加载失败，点击重试</button>;
  if (!comments) return <span role="status">正在加载评论…</span>;
  return <Comments targetType="moment" targetId={id} comments={comments} isAdmin={isAuthorized} authorName={authorName}
    authorAvatar={authorAvatar} authorAvatarNoBorder={authorAvatarNoBorder} onReplied={reload} />;
}

function ClassicBitCard({ moment, prioritize, commentCount, showComments, ...author }: CardOptions & {
  moment: Moment; prioritize: boolean; commentCount: number;
}) {
  const { authorName, authorAvatar } = author;
  const images = useMemo(() => parseMomentImages(moment).slice(0, 9), [moment]);
  const imageGroups = useMemo(() => groupMomentImages(images), [images]);
  const crops = useMemo(() => parseMomentImageCrops(moment.image_crops, images), [moment.image_crops, images]);
  const tags = useMemo(() => {
    const stored = parsePostTags(moment.tags);
    return stored.length > 0 ? stored : parseMomentTags(moment.content);
  }, [moment.content, moment.tags]);
  const segments = useMemo(() => splitMomentContent(moment.content).filter((segment) => segment.kind !== "music" || !segment.value.folded), [moment.content]);
  const positionedMusic = segments.filter(segment => segment.kind === "music");
  const contentSegments = moment.music_placement ? segments.filter(segment => segment.kind !== "music") : segments;
  const inlineMusic = useMemo(() => foldedMomentMusic(moment.content), [moment.content]);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const imageContent = images.length > 0 ? (
        <div className={`bit-media ${images.length === 1 ? "bit-media--single" : "bit-media--grid"}`}>
          {images.length === 1 ? (
            <button type="button" className="bit-media-item bit-media-item--single" style={crops[images[0]] ? { position: "relative", aspectRatio: String(crops[images[0]].aspectRatio ?? crops[images[0]].originalAspectRatio ?? 1), overflow: "hidden" } : undefined} onClick={() => setLightboxIndex(0)} aria-label="查看图片预览"><SiteImage src={images[0]} alt="" {...(crops[images[0]] ? { fill: true, style: { ...momentImageCropStyle(crops[images[0]]), objectFit: "cover" as const } } : { width: 800, height: 600 })} priority={prioritize} /></button>
          ) : (
            <div className="bit-media-grid bit-media-grid--balanced">{imageGroups.flatMap((row, rowIndex) => {
              const startIndex = imageGroups.slice(0, rowIndex).reduce((sum, group) => sum + group.length, 0);
              return row.map((src, columnIndex) => {
                const imageIndex = startIndex + columnIndex;
                return <button key={`${src}-${imageIndex}`} type="button" className={`bit-media-item ${row.length === 3 ? "bit-media-item--third" : "bit-media-item--half"}`} style={crops[src]?.aspectRatio ? { aspectRatio: String(crops[src].aspectRatio) } : undefined} onClick={() => setLightboxIndex(imageIndex)} aria-label={`图片 ${imageIndex + 1}`}><SiteImage src={src} alt="" fill sizes="(max-width: 640px) 33vw, 360px" style={momentImageCropStyle(crops[src])} priority={prioritize && imageIndex === 0} /></button>;
              });
            })}</div>
          )}
        </div>
      ) : null;
  return (
    <article className="bit-card classic-bit-card" id={`moment-${moment.id}`} data-bit data-bit-key={moment.id} data-year={moment.created_at.slice(0, 4)}>
      <div className="bit-author">
        <div className={`avatar${authorAvatar ? " avatar--image" : " is-fallback"}`} aria-hidden="true">
          {authorAvatar ? <SiteImage src={authorAvatar} alt="" fill sizes="32px" priority={prioritize} /> : null}
          <span className="avatar-fallback">{authorName.charAt(0).toUpperCase()}</span>
        </div>
        <div className="name">
          <strong>{authorName}</strong>
          {inlineMusic.map((spec, index) => <MusicEmbed key={`${spec.id}-${index}`} spec={spec} compact />)}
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
      <div className="bit-meta">
        <MomentLocation location={moment.location} />
        {tags.length > 0 ? (
          <div className="bit-tags" aria-label="絮语标签">
            <span className="bit-tag bit-tag--normal">
              <span className="bit-tag-icon" aria-hidden="true">❤</span>
              <span className="bit-tag-list">{tags.map((tag) => <span className="bit-tag-token" key={tag}>#{tag}</span>)}</span>
            </span>
          </div>
        ) : null}
        <time className="classic-bit-card__date" dateTime={moment.created_at}>{formatDate(moment.created_at)}</time>
        {showComments ? <div className="classic-bit-card__meta-actions">
          <button type="button" className="classic-bit-card__comment" onClick={() => setCommentsOpen((value) => !value)} aria-expanded={commentsOpen} aria-label={commentCount > 0 ? `查看 ${commentCount} 条评论` : "写下评论"}>评论{commentCount > 0 ? ` ${commentCount}` : ""}</button>
        </div> : null}
      </div>
      {showComments && commentsOpen ? <div className="classic-bit-comments"><MomentComments id={moment.id} {...author} /></div> : null}
      {lightboxIndex !== null ? <LightboxOverlay images={images.map((src) => ({ src, alt: "" }))} index={lightboxIndex} onIndexChange={setLightboxIndex} onClose={() => setLightboxIndex(null)} /> : null}
    </article>
  );
}
