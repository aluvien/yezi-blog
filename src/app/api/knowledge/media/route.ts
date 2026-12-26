import { requireAdminApi } from "@/lib/auth";
import { MEDIA_FILE_LIMIT, MEDIA_REQUEST_LIMIT, saveKnowledgeImage } from "@/lib/knowledge/media";
import { currentDataEpoch } from "@/lib/cloud-restore-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const error = (message: string, status: number) => Response.json({ error: message }, { status, headers });

export async function POST(request: Request) {
  const epoch = currentDataEpoch();
  // This also verifies same-origin intent for cookie-authenticated writes.
  if (!(await requireAdminApi(request))) return error("未登录或请求无效", 401);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data;"))
    return error("请求格式错误", 400);
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > MEDIA_REQUEST_LIMIT) return error("图片不能超过 20MB", 413);
  if (!request.body) return error("请求格式错误", 400);
  // A missing or falsified Content-Length must not defeat the body limit.
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MEDIA_REQUEST_LIMIT) {
        await reader.cancel();
        return error("图片不能超过 20MB", 413);
      }
      chunks.push(value);
    }
  } catch {
    return error("请求格式错误", 400);
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let form: FormData;
  try {
    form = await new Response(body, { headers: { "content-type": request.headers.get("content-type")! } }).formData();
  } catch {
    return error("请求格式错误", 400);
  }
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return error("请选择图片", 400);
  if (file.size > MEDIA_FILE_LIMIT) return error("图片不能超过 20MB", 413);
  try {
    const saved = await saveKnowledgeImage(new Uint8Array(await file.arrayBuffer()), file.type, epoch);
    return Response.json({ url: saved.url }, { headers });
  } catch {
    return error("图片保存失败，请检查文件格式和尺寸", 400);
  }
}
