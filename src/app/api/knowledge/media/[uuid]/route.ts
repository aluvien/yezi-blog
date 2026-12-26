import { requireAdminApi } from "@/lib/auth";
import { isPublishedKnowledgeImage, readKnowledgeImage } from "@/lib/knowledge/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
export async function GET(_request: Request, { params }: { params: Promise<{ uuid: string }> }) {
  const { uuid } = await params;
  if (!(await requireAdminApi()) && !isPublishedKnowledgeImage(uuid)) return new Response(null, { status: 404, headers });
  const image = await readKnowledgeImage(uuid);
  if (!image) return new Response(null, { status: 404, headers });
  return new Response(image.bytes, {
    headers: { ...headers, "Content-Type": image.mime, "Content-Security-Policy": "default-src 'none'" },
  });
}
