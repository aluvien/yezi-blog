import { parseGithubRepositoryRef } from "./github-repository-url";

export const CAPTURE_PATH = "/admin/capture";
const MAX_URL_LENGTH = 2000;
const INVALID_URL = "请粘贴完整的 HTTP 或 HTTPS 网页链接。";

export function validateCaptureLink(input: string) {
  const value = input.trim();
  if (!value || value.length > MAX_URL_LENGTH || !/^https?:\/\//i.test(value) || /[\u0000-\u001f\u007f]/.test(value)) {
    return { ok: false as const, error: INVALID_URL };
  }
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false as const, error: INVALID_URL };
  }
  if (parsed.username || parsed.password) {
    return { ok: false as const, error: "链接中包含登录凭据，请删除用户名和密码后再试。" };
  }
  return { ok: true as const, url: value, repository: parseGithubRepositoryRef(value) };
}

/** 只接受分享菜单生成的单个片段，原链接中的 +、% 和 # 保持原样。 */
export function readCaptureFragment(hash: string) {
  if (!hash.startsWith("#url=")) return null;
  const encoded = hash.slice(5);
  if (!encoded || encoded.length > MAX_URL_LENGTH * 12) return { ok: false as const, error: INVALID_URL };
  try {
    return validateCaptureLink(decodeURIComponent(encoded));
  } catch {
    return { ok: false as const, error: "无法读取分享链接，请重新分享或手动粘贴。" };
  }
}

export function captureDestination(url: string) {
  return `${CAPTURE_PATH}#url=${encodeURIComponent(url)}`;
}
