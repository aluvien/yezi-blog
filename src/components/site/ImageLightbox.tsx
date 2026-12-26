"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./ImageLightbox.module.css";

export function LightboxOverlay({
  images,
  index,
  onIndexChange,
  onClose,
}: {
  images: Array<{ src: string; alt: string }>;
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
}) {
  const hasMultiple = images.length > 1;
  const scrollRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const animationRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  const [active, setActive] = useState(index);
  const [closing, setClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const touch = useRef<{ x: number; y: number; vertical: boolean; moved: boolean; multi: boolean } | null>(null);
  const suppressClick = useRef(false);
  const mouseDown = useRef<{ x: number; y: number } | null>(null);

  const requestClose = useCallback(() => {
    if (closeTimer.current !== null) return;
    setClosing(true);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    closeTimer.current = setTimeout(() => onCloseRef.current(), reduced ? 0 : 180);
  }, []);

  const scrollToIndex = useCallback((i: number, smooth: boolean) => {
    const el = scrollRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(images.length - 1, i));
    const child = el.children[clamped] as HTMLElement | undefined;
    if (!child) return;
    const target = child.offsetLeft - (el.clientWidth - child.offsetWidth) / 2;
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    if (!smooth || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      el.scrollLeft = target;
      return;
    }
    const start = el.scrollLeft;
    const distance = target - start;
    const startTime = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / 300);
      el.scrollLeft = start + distance * (1 - Math.pow(1 - t, 3));
      if (t < 1) animationRef.current = requestAnimationFrame(step);
      else animationRef.current = null;
    };
    animationRef.current = requestAnimationFrame(step);
  }, [images.length]);
  const goTo = useCallback((i: number) => scrollToIndex(i, true), [scrollToIndex]);

  useEffect(() => {
    scrollToIndex(index, false);
    // The initial index is captured at mount; subsequent changes come from scrolling.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => {
      if (closeTimer.current !== null) clearTimeout(closeTimer.current);
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.preventDefault(); requestClose(); }
      else if (e.key === "ArrowLeft" && hasMultiple) { e.preventDefault(); goTo(active - 1); }
      else if (e.key === "ArrowRight" && hasMultiple) { e.preventDefault(); goTo(active + 1); }
      else if (e.key === "Tab") {
        const buttons = Array.from(dialogRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [])
          .filter((button) => button.getClientRects().length > 0);
        if (!buttons.length) return;
        const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (e.shiftKey && current <= 0) { e.preventDefault(); buttons[buttons.length - 1].focus(); }
        else if (!e.shiftKey && (current === -1 || current === buttons.length - 1)) { e.preventDefault(); buttons[0].focus(); }
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [active, goTo, hasMultiple, requestClose]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const center = el.scrollLeft + el.clientWidth / 2;
    let nearest = 0;
    let best = Infinity;
    Array.from(el.children).forEach((child, i) => {
      const node = child as HTMLElement;
      const d = Math.abs(node.offsetLeft + node.offsetWidth / 2 - center);
      if (d < best) { best = d; nearest = i; }
    });
    if (nearest !== active) { setActive(nearest); onIndexChange(nearest); }
  }, [active, onIndexChange]);

  const onTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length !== 1) {
      if (touch.current) touch.current.multi = true;
      setDragY(0);
      return;
    }
    touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, vertical: false, moved: false, multi: false };
    suppressClick.current = false;
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const start = touch.current;
    if (!start) return;
    if (e.touches.length !== 1) { start.multi = true; setDragY(0); return; }
    if (start.multi) return;
    const dx = e.touches[0].clientX - start.x;
    const dy = e.touches[0].clientY - start.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) start.moved = true;
    if (dy > 10 && dy > Math.abs(dx) * 1.3) start.vertical = true;
    if (start.vertical) setDragY(Math.max(0, dy));
  };
  const onTouchEnd = () => {
    const start = touch.current;
    if (!start) return;
    suppressClick.current = start.moved || start.multi;
    if (start.vertical && !start.multi && dragY > 100) requestClose();
    else setDragY(0);
    touch.current = null;
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      className={`fixed inset-0 z-[100] bg-black/90 ${styles.overlay} ${closing ? styles.closing : ""}`}
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") { mouseDown.current = { x: e.clientX, y: e.clientY }; suppressClick.current = false; }
      }}
      onPointerMove={(e) => {
        const start = mouseDown.current;
        if (start && (Math.abs(e.clientX - start.x) > 8 || Math.abs(e.clientY - start.y) > 8)) suppressClick.current = true;
      }}
      onPointerUp={() => { mouseDown.current = null; }}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => { touch.current = null; setDragY(0); suppressClick.current = true; }}
      onClick={(e) => {
        e.stopPropagation();
        if (suppressClick.current) { suppressClick.current = false; return; }
        requestClose();
      }}
    >
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={`flex h-full w-full snap-x snap-mandatory items-center gap-6 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${styles.scroller}`}
        style={dragY ? { transform: `translateY(${dragY}px)`, transition: "none" } : undefined}
      >
        {images.map((img, i) => (
          <div key={i} className="flex h-full w-full shrink-0 snap-start items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {Math.abs(i - active) <= 1 && <img
              src={img.src}
              alt={img.alt}
              draggable={false}
              className="max-h-[84vh] max-w-[86vw] select-none object-contain"
              onClick={(e) => e.stopPropagation()}
            />}
          </div>
        ))}
      </div>
      {hasMultiple && (
        <>
          <button
            type="button"
            aria-label="上一张"
            disabled={active === 0}
            onClick={(e) => { e.stopPropagation(); goTo(active - 1); }}
            className="absolute left-6 top-1/2 hidden h-14 w-14 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 p-0 text-white backdrop-blur transition hover:bg-white/30 disabled:opacity-30 md:flex"
          >
            <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <button
            type="button"
            aria-label="下一张"
            disabled={active === images.length - 1}
            onClick={(e) => { e.stopPropagation(); goTo(active + 1); }}
            className="absolute right-6 top-1/2 hidden h-14 w-14 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 p-0 text-white backdrop-blur transition hover:bg-white/30 disabled:opacity-30 md:flex"
          >
            <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m9 18 6-6-6-6" />
            </svg>
          </button>
        </>
      )}
      <button
        ref={closeButtonRef}
        type="button"
        aria-label="关闭"
        onClick={(e) => {
          e.stopPropagation();
          requestClose();
        }}
        className="absolute right-5 top-4 z-10 flex h-14 w-14 items-center justify-center text-white/65 transition-colors hover:text-white"
      >
        <svg className="h-8 w-8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="m5 5 14 14M19 5 5 19" />
        </svg>
      </button>
      {hasMultiple && (
        <span className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/40 px-3 py-1 font-mono text-xs text-white/80">
          {active + 1} / {images.length}
        </span>
      )}
    </div>
  );
}

export function ArticleImageWrapper({ children }: { children: React.ReactNode }) {
  const [lightbox, setLightbox] = useState<{ images: Array<{ src: string; alt: string }>; index: number } | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    const images = Array.from(root.querySelectorAll<HTMLImageElement>(".article-content-image"));
    const cleanups = images.map((image) => {
      const markLoaded = () => {
        image.classList.remove("site-image-loading");
        image.classList.add("site-image-ready");
      };
      if (image.complete && image.naturalWidth > 0) markLoaded();
      else image.addEventListener("load", markLoaded, { once: true });
      return () => image.removeEventListener("load", markLoaded);
    });
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [children]);

  const handleClick = useCallback((e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    const container = e.currentTarget as HTMLElement;
    if (target.tagName === "IMG" && container.contains(target)) {
      const img = target as HTMLImageElement;
      const images = Array.from(container.querySelectorAll("img")).map((item) => ({
        // 正文缩略图使用 Next Image 优化地址，灯箱改回原图地址。
        src: item.dataset.originalSrc || item.currentSrc || item.src,
        alt: item.alt,
      }));
      const originalSrc = img.dataset.originalSrc || img.currentSrc || img.src;
      const index = Math.max(0, images.findIndex((item) => item.src === originalSrc));
      setLightbox({ images, index });
    }
  }, []);

  return (
    <>
      <div ref={contentRef} onClick={handleClick}>{children}</div>
      {lightbox && (
        <LightboxOverlay
          images={lightbox.images}
          index={lightbox.index}
          onIndexChange={(index) => setLightbox((current) => current ? { ...current, index } : current)}
          onClose={() => setLightbox(null)}
        />
      )}
    </>
  );
}
