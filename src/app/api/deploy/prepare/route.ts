import fs from "node:fs";
import path from "node:path";
import { readLimitedJson, RequestBodyError } from "@/lib/request";
import { readReleaseNotice } from "../../../../../scripts/release-manifest.mjs";

export const runtime = "nodejs";

/** CI wakes the preparation worker. The administrator still activates the release. */
export async function POST(request: Request) {
  const cache = process.env.DEPLOY_PREBUILT_DIR;
  if (!cache) return new Response(null, { status: 404 });
  let notice;
  try {
    const body = await readLimitedJson(request, 4096);
    notice = readReleaseNotice(body, fs.readFileSync(path.join(cache, "signer.pub")));
  } catch (error) {
    return new Response(null, { status: error instanceof RequestBodyError ? error.status : 403 });
  }
  const signal = path.join(cache, `notify-${notice.phase}`);
  let previous = 0;
  try { previous = Number(fs.readFileSync(signal, "utf8")); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  if (notice.issuedAt > previous) fs.writeFileSync(signal, String(notice.issuedAt), { mode: 0o600 });
  return new Response(null, { status: 204 });
}
