import type { Metadata } from "next";
import Workspace from "@/components/knowledge/Workspace";

export const metadata: Metadata = { title: "我的知识库" };

export default async function KnowledgePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return <Workspace params={await searchParams} />;
}
