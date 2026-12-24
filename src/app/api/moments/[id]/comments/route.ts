import { commentTargetExists, getSiteSettings } from "@/lib/db";
import { momentCommentsEnabled } from "@/lib/moment-feed";
import { publicComments } from "@/lib/public-comments";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = Number((await params).id);
  const settings = getSiteSettings();
  if (!Number.isSafeInteger(id) || id <= 0 || !momentCommentsEnabled(settings) || !commentTargetExists("moment", id)) {
    return Response.json({ error: "评论不可用" }, { status: 404 });
  }
  return Response.json(publicComments("moment", id, settings), { headers: { "Cache-Control": "no-store" } });
}
