"use client";

import { useEffect, useRef } from "react";

/** Preserve the first paint and only accent an actual change to the count. */
export function ChangingCount({ value }: { value: number }) {
  const previous = useRef(value);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const change = value - previous.current;
    previous.current = value;
    if (!change || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = ref.current?.animate?.([
      { transform: `translateY(${change > 0 ? 3 : -3}px)`, opacity: 0.55 },
      { transform: "translateY(0)", opacity: 1 },
    ], { duration: 170, easing: "ease-out" });
    return () => animation?.cancel();
  }, [value]);
  return <span ref={ref} className="inline-block tabular-nums">{value}</span>;
}
