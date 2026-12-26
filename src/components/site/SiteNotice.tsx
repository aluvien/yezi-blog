"use client";

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

const NoticeContext = createContext<(text: string) => void>(() => {});

export function useSiteNotice() {
  return useContext(NoticeContext);
}

// Keep brief reader feedback independent of the admin notification bundle.
export function SiteNoticeProvider({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  const notify = useCallback((text: string) => setNotice({ text }), []);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 2400);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <NoticeContext.Provider value={notify}>
      {children}
      <div className="classic-site-notice" aria-live="polite" aria-atomic="true">
        {notice && <span>{notice.text}</span>}
      </div>
    </NoticeContext.Provider>
  );
}
