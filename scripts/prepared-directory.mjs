import path from "node:path";

export function preparedDirectory(cache, commit) {
  if (!path.isAbsolute(cache) || !/^[0-9a-f]{40}$/.test(commit)) throw new Error("发布目录或提交号无效");
  return path.join(cache, commit);
}
