"use client";

import { useMemo, useState } from "react";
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

export function ClassicBitsList({ moments, authorName, authorAvatar, commentCounts = {}, commentSections = [], showInteractions = true, showComments = true }: { moments: Moment[]; authorName: string; authorAvatar?: string; commentCounts?: Record<string, number>; commentSections?: React.ReactNode[]; showInteractions?: boolean; showComments?: boolean }) {
  return (
    <div id="bits-list">
      {moments.map((moment, index) => <ClassicBitCard key={moment.id} moment={moment} authorName={authorName} authorAvatar={authorAvatar} prioritize={index === 0} commentCount={commentCounts[String(moment.id)] ?? 0} commentSection={commentSections[index]} showInteractions={showInteractions} showComments={showComments} />)}
    </div>
  );
}

function ClassicBitCard({ moment, authorName, authorAvatar, prioritize, commentCount, commentSection, showInteractions, showComments }: { moment: Moment; authorName: string; authorAvatar?: string; prioritize: boolean; commentCount: number; commentSection?: React.ReactNode; showInteractions: boolean; showComments: boolean }) {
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
        {showInteractions && showComments ? <div className="classic-bit-card__meta-actions">
          <button type="button" className="classic-bit-card__comment" onClick={() => setCommentsOpen((value) => !value)} aria-expanded={commentsOpen} aria-label={commentCount > 0 ? `查看 ${commentCount} 条评论` : "写下评论"}>评论{commentCount > 0 ? ` ${commentCount}` : ""}</button>
        </div> : null}
      </div>
      {showComments && commentsOpen && commentSection ? <div className="classic-bit-comments">{commentSection}</div> : null}
      {lightboxIndex !== null ? <LightboxOverlay images={images.map((src) => ({ src, alt: "" }))} index={lightboxIndex} onIndexChange={setLightboxIndex} onClose={() => setLightboxIndex(null)} /> : null}
    </article>
  );
}
