import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import PublicLife from "@/components/site/PublicLife";
import Workspace from "@/components/knowledge/Workspace";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const params = await searchParams;
  if (params.view === "mine") return { title: "我的知识库", robots: { index: false, follow: false } };
  return { title: "小记", description: "记录所思所见，收藏值得重读的内容。", alternates: { canonical: "/life" } };
}
export default async function LifePage({ searchParams }: Props) {
  const params = await searchParams;
  const owner = !!(await getSession());
  if (params.view === "mine") {
    if (!owner) redirect("/admin/login?next=knowledge");
    return <Workspace params={params} />;
  }
  return <PublicLife params={params} owner={owner} />;
}
