import { getSiteSettings } from "@/lib/db";
import { getMomentFeedPage } from "@/lib/moment-feed";

export const runtime = "nodejs";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const year = params.get("year") ?? "";
  const query = params.get("q")?.trim() ?? "";
  const cursors = ["anchor", "older", "newer"].filter(key => params.has(key));
  const key = cursors[0];
  const id = key ? Number(params.get(key)) : 0;
  if ((year && !/^\d{4}$/.test(year)) || cursors.length > 1 ||
      (key && (!Number.isSafeInteger(id) || id <= 0))) {
    return Response.json({ error: "筛选参数无效" }, { status: 400 });
  }
  try {
    const page = getMomentFeedPage(getSiteSettings(), { year, query, ...(key ? { [key]: id } : {}) });
    return Response.json(page, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RangeError) return Response.json({ error: "絮语已删除，请刷新列表" }, { status: 404 });
    throw error;
  }
}
