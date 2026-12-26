import { requireAdminApi } from "@/lib/auth";
import { db } from "@/lib/db/core";
import { exportFormat, libraryExportChunks, type ExportReference } from "@/lib/admin/library-export";

type ExportRow = ExportReference & { id: number };
export async function GET(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  if (!(await requireAdminApi())) return Response.json({ error: "未登录" }, { status: 401, headers });
  const format = exportFormat(new URL(request.url).searchParams.get("format") || "json");
  if (!format) return Response.json({ error: "不支持的格式" }, { status: 400, headers });
  const maxId = (db.prepare("SELECT COALESCE(MAX(id), 0) AS id FROM reference_library").get() as { id: number }).id;
  const query = db.prepare("SELECT * FROM reference_library WHERE id > ? AND id <= ? ORDER BY id LIMIT 100");
  const chunks = libraryExportChunks(format.format, maxId, (after, upper) => query.all(after, upper) as ExportRow[]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      try {
        const chunk = chunks.next();
        if (chunk.done) controller.close();
        else controller.enqueue(encoder.encode(chunk.value));
      } catch (error) {
        controller.error(error);
      }
    },
    cancel() {
      chunks.return(undefined);
    },
  });
  return new Response(stream, {
    headers: {
      ...headers,
      "Content-Type": format.type,
      "Content-Disposition": `attachment; filename="yezi-library.${format.extension}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
