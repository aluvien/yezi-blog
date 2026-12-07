import { MusicEmbed } from "@/components/site/MusicEmbed";
import type { MomentSegment } from "@/lib/music";
import { buildVideoEmbedUrl } from "@/lib/video";

export function MomentBodySegment({ segment, textClassName }: { segment: MomentSegment; textClassName?: string }) {
  switch (segment.kind) {
    case "text":
      return <p className={textClassName}>{segment.value}</p>;
    case "music":
      return <MusicEmbed spec={segment.value} />;
    case "video-file":
      return <video src={segment.value} controls playsInline preload="none" width="100%" />;
    case "video": {
      const spec = segment.value;
      return (
        <div className="blog-video">
          <iframe
            src={buildVideoEmbedUrl(spec)}
            data-video-platform={spec.platform}
            title={spec.platform === "bilibili" ? "Bilibili 视频" : "YouTube 视频"}
            loading="lazy"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
            referrerPolicy="strict-origin-when-cross-origin"
            allowFullScreen
          />
        </div>
      );
    }
  }
}
