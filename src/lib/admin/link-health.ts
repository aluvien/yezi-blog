import { safeRemoteFetch } from "@/lib/remote-fetch";

export async function checkOriginalLink(url: string, request = safeRemoteFetch) {
  const signal = AbortSignal.timeout(5000);
  try {
    for (let hop = 0; hop <= 3; hop++) {
      const response = await request(url, { signal, timeoutMs: 5000 });
      await response.body?.cancel().catch(() => {});
      const { status } = response;
      if (response.ok) return "可访问";
      if (status === 404 || status === 410) return `原文失效（${status}）`;
      const location = response.headers.get("location");
      if (![301, 302, 303, 307, 308].includes(status) || !location) return `需核对（${status}）`;
      // Every hop goes through safeRemoteFetch, including cross-host redirects.
      url = new URL(location, url).href;
    }
    return "需核对（跳转过多）";
  } catch {
    return signal.aborted ? "需核对（超时）" : "需核对（无法访问）";
  }
}
