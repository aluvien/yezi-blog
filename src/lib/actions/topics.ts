"use server";

import { requireAdmin } from "@/lib/auth";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/lib/db/core";
import { isTopicType, removeTopic, saveTopic, setItemTopics, topicIdsFor } from "@/lib/db/topics";
import { isCloudRestoreActive } from "@/lib/cloud-restore-guard";

export async function changeTopic(data: FormData) {
  await requireAdmin();
  if (isCloudRestoreActive()) redirect("/admin/topics?error=restore");
  const action = data.get("action");
  let id = Number(data.get("id"));
  let next = "";
  try {
    if (action === "save") {
      id = saveTopic(
        String(data.get("name") || ""),
        data.get("visibility") === "public" ? "public" : "private",
        Number(data.get("order")),
        id,
      );
    } else if (action === "remove" && id && data.get("confirm") === "on") {
      removeTopic(id, Number(data.get("destination")) || undefined);
      id = 0;
    } else if (id && action === "membership") {
      const selected = data.getAll("item");
      if (!selected.length || selected.length > 50) throw new Error();
      db.transaction(() => {
        for (const key of selected) {
          const [type, raw] = String(key).split(":");
          const item = Number(raw);
          if (!isTopicType(type) || !Number.isSafeInteger(item)) throw new Error();
          const ids = new Set(topicIdsFor(type, item));
          if (data.get("operation") === "add") ids.add(id);
          else if (data.get("operation") === "remove") ids.delete(id);
          else throw new Error();
          setItemTopics(type, item, [...ids]);
        }
      }).immediate();
      const params = new URLSearchParams(String(data.get("back") || ""));
      params.set("id", String(id));
      next = params.toString();
    } else throw new Error();
  } catch {
    redirect("/admin/topics?error=invalid");
  }
  revalidatePath("/life");
  revalidatePath("/admin/topics");
  revalidatePath("/admin/references");
  redirect("/admin/topics" + (next ? "?" + next : id ? "?id=" + id : ""));
}
