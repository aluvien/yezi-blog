import { isIP } from "node:net";
import { parseXStatusUrl } from "@/lib/article-reference-url";
import { isBlockedNetworkAddress } from "@/lib/remote-url";

function blockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return true;
  if (["metadata.google.internal", "metadata.google", "instance-data.ec2.internal"].includes(host)) return true;

  const ipVersion = isIP(host);
  return ipVersion > 0 ? isBlockedNetworkAddress(host) : false;
}

export function normalizeReferenceUrl(input: unknown): string {
  const raw = String(input ?? "").trim();
  if (!raw || raw.length > 2_000) throw new Error("引用网址过长");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("请输入有效的 http 或 https 网址");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("引用网址只支持 http 或 https");
  if (url.username || url.password || blockedHost(url.hostname)) throw new Error("这个网址不允许读取");
  const xStatus = parseXStatusUrl(url.toString());
  if (xStatus) return xStatus.canonicalUrl;
  url.hash = "";
  return url.toString();
}
