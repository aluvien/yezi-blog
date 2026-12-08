import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { setSiteSettings } from "@/lib/db";
import { finishFirstRunSetup, hasPendingFirstRunSetup } from "@/lib/first-run-setup";
import { readLimitedJson, RequestBodyError } from "@/lib/request";
import { validateSameOriginWrite } from "@/lib/request-security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const rejected = validateSameOriginWrite(request, { requireCsrfHeader: true, requireJson: true });
  if (rejected) return NextResponse.json({ error: rejected.message }, { status: rejected.status });
  if (!await getSession()) {
    return NextResponse.json({ error: "请先登录后台" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await readLimitedJson(request, 4096);
  } catch (error) {
    if (!(error instanceof RequestBodyError)) throw error;
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  const name = body && typeof body === "object" && "name" in body && typeof body.name === "string" ? body.name.trim() : "";
  if (!name || name.length > 80) {
    return NextResponse.json({ error: "请输入 1 到 80 个字符的站点名称" }, { status: 400 });
  }
  if (!hasPendingFirstRunSetup()) {
    return NextResponse.json({ error: "此站点已完成初始化" }, { status: 409 });
  }
  setSiteSettings({ site_name: name });
  finishFirstRunSetup();
  revalidatePath("/", "layout");
  return NextResponse.json({ ok: true });
}
