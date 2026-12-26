import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/auth";
import PublicLife from "@/components/site/PublicLife";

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
  // 兼容旧书签与笔记内链。私有工作区只在后台渲染。
  if (params.view === "mine") {
    const query = new URLSearchParams();
    for (const key of ["item", "tab", "kind", "topic", "tag", "q", "page", "ref", "annotation", "new"]) {
      const value = params[key];
      if (typeof value === "string" && value) query.set(key, value);
    }
    if (!(await getSession())) {
      query.set("next", "knowledge");
      redirect(`/admin/login?${query}`);
    }
    redirect(query.size ? `/admin/knowledge?${query}` : "/admin/knowledge");
  }
  return <PublicLife params={params} />;
}
