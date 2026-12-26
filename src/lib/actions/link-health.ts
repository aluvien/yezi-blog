"use server";

import { requireAdmin } from "@/lib/auth";
import { db } from "@/lib/db/core";
import { checkOriginalLink } from "@/lib/admin/link-health";

export async function checkSavedLinks(before: number | null) {
  await requireAdmin();
  if (before !== null && (!Number.isSafeInteger(before) || before < 1)) throw new Error("无效的收藏位置");
  const rows = db
    .prepare("SELECT id, title, url FROM reference_library WHERE id < ? ORDER BY id DESC LIMIT 6")
    .all(before ?? Number.MAX_SAFE_INTEGER) as { id: number; title: string; url: string }[];
  const items = await Promise.all(
    rows.slice(0, 5).map(async ({ id, title, url }) => ({ id, title: title || url, status: await checkOriginalLink(url) })),
  );
  return { items, next: rows.length > 5 ? items[4].id : null };
}
