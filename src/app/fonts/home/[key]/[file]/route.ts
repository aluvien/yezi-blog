import { readFile } from "node:fs/promises";
import path from "node:path";
import { homeFontDirectory } from "@/lib/home-font-refresh";

export async function GET(_request: Request, { params }: { params: Promise<{ key: string; file: string }> }) {
  const { key, file } = await params;
  if (!/^[a-f0-9]{24}$/.test(key) || !/^(lxgw-wenkai-lite|noto-serif-sc-(400|600))\.woff2$/.test(file)) {
    return new Response(null, { status: 404 });
  }
  try {
    const data = await readFile(path.join(homeFontDirectory(), key, file));
    return new Response(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), {
      headers: { "Content-Type": "font/woff2", "Cache-Control": "public, max-age=31536000, immutable" },
    });
  } catch {
    return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  }
}
