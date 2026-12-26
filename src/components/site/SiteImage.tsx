"use client";

import Image, { getImageProps } from "next/image";
import { useState, type CSSProperties } from "react";
import { preload } from "react-dom";
import imageLoader from "@/lib/image-loader";
import { canOptimizeHomeHero, HOME_HERO_SIZES } from "@/lib/home-responsive-image";

type SiteImageProps = {
  src: string;
  alt: string;
  className?: string;
  sizes?: string;
  fill?: boolean;
  width?: number;
  height?: number;
  quality?: number;
  priority?: boolean;
  loading?: "lazy" | "eager";
  preloadMedia?: string;
  style?: CSSProperties;
};

function isLocalImage(src: string): boolean {
  return src.startsWith("/") && !src.startsWith("//") && !src.startsWith("/_next/");
}

const FALLBACK_IMAGE = "/placeholder.svg";

/**
 * 前台图片统一入口：本地上传图交给 Next Image 按需缩放，外部 URL 保留原生 img 兼容性。
 * fill 模式下由调用方提供 relative 容器，避免图片加载前撑开布局。
 */
export function SiteImage({
  src,
  alt,
  className = "",
  sizes = "100vw",
  fill = false,
  width,
  height,
  quality = 72,
  priority = false,
  loading,
  preloadMedia,
  style,
}: SiteImageProps) {
  const [loadedSrc, setLoadedSrc] = useState<string | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedLoading = priority ? "eager" : (loading ?? "lazy");
  const renderedSrc = failedSrc === src ? FALLBACK_IMAGE : src;
  const loaded = loadedSrc === renderedSrc || failedSrc === src;
  const failed = failedSrc === src;
  const imageClassName = [
    "site-image-media",
    loaded ? "site-image-ready" : "site-image-loading",
    fill && !isLocalImage(src) ? "absolute inset-0" : "",
    className,
  ].filter(Boolean).join(" ");
  const handleLoaded = () => setLoadedSrc(renderedSrc);
  const handleError = () => {
    if (renderedSrc === FALLBACK_IMAGE) return;
    setLoadedSrc(FALLBACK_IMAGE);
    setFailedSrc(src);
  };

  const preloadProps = preloadMedia && isLocalImage(src) && !failed
    ? getImageProps({ src, alt, loader: imageLoader, sizes, quality, ...(fill ? { fill: true as const } : { width: width ?? 1200, height: height ?? 800 }) }).props
    : null;
  if (preloadMedia && !failed) {
    preload(preloadProps?.src ?? src, {
      as: "image", media: preloadMedia, fetchPriority: "high",
      imageSrcSet: preloadProps?.srcSet, imageSizes: preloadProps?.sizes,
    });
  }

  return isLocalImage(src) && !failed ? (
    <Image
      src={src}
      alt={alt}
      loader={imageLoader}
      {...(fill ? { fill: true as const } : { width: width ?? 1200, height: height ?? 800 })}
      sizes={sizes}
      quality={quality}
      preload={priority}
      loading={resolvedLoading}
      decoding="async"
      className={imageClassName}
      style={style}
      onLoad={handleLoaded}
      onError={handleError}
    />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={renderedSrc}
      alt={alt}
      width={width}
      height={height}
      loading={resolvedLoading}
      decoding="async"
      className={`${imageClassName} ${fill ? "absolute inset-0" : ""}`}
      style={style}
      onLoad={handleLoaded}
      onError={handleError}
    />
  );
}

export function HomeHeroImage({ src, alt }: { src: string; alt: string }) {
  const responsive = canOptimizeHomeHero(src)
    ? getImageProps({ src, alt, loader: imageLoader, width: 1920, height: 720, sizes: HOME_HERO_SIZES, quality: 75 }).props
    : null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const optimized = responsive && failedSrc !== src ? responsive : null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // Keep candidate selection ahead of src during in-place image updates.
      // Otherwise Safari can start the fallback request before applying sizes.
      sizes={optimized?.sizes}
      srcSet={optimized?.srcSet}
      src={optimized?.src ?? src}
      alt={alt}
      loading="eager"
      fetchPriority="high"
      ref={node => {
        // The preload may already have failed before hydration attached onError.
        if (optimized && node?.complete && !node.naturalWidth) setFailedSrc(src);
      }}
      onError={() => { if (optimized) setFailedSrc(src); }}
    />
  );
}
