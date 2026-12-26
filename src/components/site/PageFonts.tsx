// React hoists these hints into the head. Keep the face rules local to this
// page so that navigating away restores the generic unicode ranges.
export function PageFonts({ css, hrefs }: { css: string; hrefs: string[] }) {
  if (!css) return null;
  return (
    <>
      {hrefs.map((href) => (
        <link key={href} rel="preload" as="font" href={href} type="font/woff2" crossOrigin="anonymous" />
      ))}
      <style>{css}</style>
    </>
  );
}
