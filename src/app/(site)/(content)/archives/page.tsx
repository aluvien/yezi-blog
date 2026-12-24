import type { Metadata } from "next";
import { ClassicArchive } from "@/components/site/ClassicArchive";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "归档", description: "按时间浏览所有文章与絮语。", alternates: { canonical: PUBLIC_ROUTES.archives } };

export default function ArchivesPage() {
  return <ClassicArchive />;
}
