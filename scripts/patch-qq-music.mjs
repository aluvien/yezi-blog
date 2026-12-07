import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const directory = path.dirname(require.resolve("@sansenjian/qq-music-api/services"));

// v2.4.0 includes the remaining ptuiCB arguments in the check_sig URL when
// QQ returns its compact callback. Stop at the closing quote and validate the destination.
const replacements = [
  [String.raw`const urlMatch = data.match(/(?:'((?:https?|ftp):\/\/[^\s/$.?#].[^\s]*)')/g);
		if (!urlMatch || !urlMatch[0]) return errorResponse("登录检查失败", 502);
		const checkSigCookie = (await fetchWithTimeout(urlMatch[0].replace(/'/g, "")`, String.raw`const urlMatch = data.match(/'(https:\/\/(?:[a-z0-9-]+\.)+qq\.com\/check_sig(?:\?[^'\s]*)?)'/i);
		if (!urlMatch) return errorResponse("登录检查失败", 502);
		const checkSigCookie = (await fetchWithTimeout(urlMatch[1]`],
  ['console.error("获取用户歌单失败:", error);', '/* The SDK error may contain authenticated request headers. */'],
];

for (const file of ["services.js", "services.cjs"]) {
  const target = path.join(directory, file);
  let source = fs.readFileSync(target, "utf8");
  for (const [before, after] of replacements) {
    if (source.includes(after)) continue;
    if (!source.includes(before)) throw new Error("QQ Music SDK implementation changed: " + file);
    source = source.replace(before, () => after);
  }
  fs.writeFileSync(target, source);
}
