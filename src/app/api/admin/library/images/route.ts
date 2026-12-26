import { requireAdminApi } from "@/lib/auth";
import { listImageAttachmentsPage } from "@/lib/db/attachments";

export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!(await requireAdminApi())) return Response.json({ error: "未登录" }, { status: 401, headers });
  const params = new URL(request.url).searchParams;
  return Response.json(listImageAttachmentsPage(Number(params.get("page") || 1), params.get("q") || ""), { headers });
}
