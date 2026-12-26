import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { db } from "@/lib/db/core";
import { getProjectRoot } from "@/lib/uploads";
import { validateSameOriginWrite } from "@/lib/request-security";
import { readLimitedJson } from "@/lib/request";
import { currentDataEpoch, dataWriteRejection } from "@/lib/cloud-restore-guard";
import { withDataFilesLock, withDataFileMutation } from "@/lib/data-files-lock";
import { libraryExportChunks, type ExportReference } from "@/lib/admin/library-export";
import { collectPackage } from "@/lib/knowledge/transfer-export";
import { writePackage, type Bundle } from "@/lib/knowledge/transfer-package";
import { analyzeBundle, checkMedia, importBundle } from "@/lib/knowledge/transfer-import";
import { loadInput } from "@/lib/knowledge/transfer-input";
import { sha256, MB } from "@/lib/knowledge/transfer-format";
import { exportStage, startStage, withStage, appendPart, markChecked, filesFor } from "@/lib/knowledge/transfer-staging";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const error = (message: string, status = 400) => Response.json({ error: message }, { headers, status });
const json = (data: object) => Response.json(data, { headers });
const dispose = (dir: string) => fs.rmSync(dir, { recursive: true, force: true });

function download(stream: Readable, name: string, type: string) {
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
    headers: { ...headers, "Content-Type": type, "Content-Disposition": 'attachment; filename="' + name + '"' },
  });
}

export async function GET(request: Request) {
  if (!(await getSession())) return error("请先登录。", 401);
  const params = new URL(request.url).searchParams;
  const format = params.get("format");
  const asset = params.get("asset");
  if (asset && /^[a-f0-9]{64}$/.test(asset)) {
    const file = path.join(getProjectRoot(), "data", "knowledge-files", asset);
    if (fs.existsSync(file) && fs.lstatSync(file).isFile())
      return download(fs.createReadStream(file), "attachment.bin", "application/octet-stream");
    return error("附件不存在。", 404);
  }
  if (format === "bookmarks") {
    const upper = db.prepare("SELECT coalesce(max(id),0) FROM reference_library").pluck().get() as number;
    const statement = db.prepare(
      "SELECT id,url,title,category,note FROM reference_library WHERE id>? AND id<=? ORDER BY id LIMIT 100",
    );
    const chunks = libraryExportChunks(
      "html",
      upper,
      (from, to) => statement.all(from, to) as (ExportReference & { id: number })[],
    );
    return download(Readable.from(chunks), "bookmarks.html", "text/html; charset=utf-8");
  }
  if (format === "markdown") {
    function* markdown() {
      const rows = db.prepare(`SELECT n.id,n.title,n.markdown FROM notes n JOIN knowledge_items k ON k.type='note'
        AND k.item_id=n.id AND k.deleted_at IS NULL WHERE n.id>? ORDER BY n.id LIMIT 10`);
      let cursor = 0;
      for (;;) {
        const batch = rows.all(cursor) as { id: number; title: string; markdown: string }[];
        if (!batch.length) return;
        for (const row of batch) {
          cursor = row.id;
          yield "# " + row.title.replace(/[\r\n]+/g, " ") + "\n\n" + row.markdown + "\n\n---\n\n";
        }
      }
    }
    return download(Readable.from(markdown()), "notes.md", "text/markdown; charset=utf-8");
  }
  if (format !== "json" && format !== "bundle") return error("请选择导出格式。");
  const dir = exportStage();
  try {
    const bundle = await withDataFilesLock(async () => collectPackage(db, dir));
    const compressed = format === "bundle";
    const file = await writePackage(dir, bundle, compressed);
    const stream = fs.createReadStream(file);
    stream.once("close", () => dispose(dir));
    return download(
      stream,
      compressed ? "yezi-knowledge.tar.gz" : "yezi-knowledge.json",
      compressed ? "application/gzip" : "application/json",
    );
  } catch {
    dispose(dir);
    return error("无法导出，请检查附件完整性和文件大小。");
  }
}

type Payload = { files?: unknown; id?: string; restorePublic?: boolean };
export async function POST(request: Request) {
  const rejection = validateSameOriginWrite(request, { requireCsrfHeader: true });
  if (rejection) return error(rejection.message, rejection.status);
  const session = await getSession();
  if (!session) return error("请先登录。", 401);
  const params = new URL(request.url).searchParams;
  const operation = params.get("op");
  try {
    if (operation === "append") {
      return await withStage(session.id, params.get("id") ?? "", async (dir, data) => {
        const offset = await appendPart(dir, data, Number(params.get("index")), Number(params.get("offset")), request);
        return json({ offset });
      });
    }
    const payload = await readLimitedJson<Payload>(request, 2 * MB);
    if (operation === "start") return json({ id: startStage(session.id, payload.files, currentDataEpoch()) });
    if (!payload.id || !["preview", "apply", "discard"].includes(operation ?? "")) return error("导入操作无效。");
    return await withStage(session.id, payload.id, async (dir, data) => {
      if (operation === "discard") {
        dispose(dir);
        return json({ discarded: true });
      }
      if (dataWriteRejection(data.epoch)) return error("此网站已恢复过数据，请重新导入。", 409);
      const staging = path.join(dir, "stage");
      const cached = path.join(dir, "checked.json");
      if (operation === "preview") {
        if (data.checked) return error("此批次已预览，请确认导入或重新选择。");
        const input = await loadInput(filesFor(dir, data), staging);
        const { preview } = analyzeBundle(db, input.bundle, input.invalid, input.duplicates, input.warnings);
        await checkMedia(input.bundle, staging);
        const value = JSON.stringify(input.bundle);
        fs.writeFileSync(cached, value, { flag: "wx", mode: 0o600 });
        markChecked(dir, data, sha256(value));
        return json({ preview });
      }
      if (!data.checked) return error("请先完成导入预览。");
      const value = fs.readFileSync(cached, "utf8");
      if (sha256(value) !== data.checked) return error("预览数据已变化，请重新导入。", 409);
      const bundle = JSON.parse(value) as Bundle;
      const result = await withDataFileMutation(async () => {
        const current = await getSession();
        if (!current || current.id !== session.id) throw new Error("登录已过期。");
        return importBundle(db, bundle, staging, payload.restorePublic === true);
      }, data.epoch);
      dispose(dir);
      for (const url of ["/life", "/references", "/admin", "/admin/references", "/admin/topics"]) revalidatePath(url);
      return json({ result });
    });
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "";
    return error(/^[\u3400-\u9fff]/.test(message) ? message : "导入失败，请检查文件、版本和附件。");
  }
}
