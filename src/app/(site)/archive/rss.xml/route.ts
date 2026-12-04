import { createRssResponse } from "@/lib/rss";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return createRssResponse("archives");
}
