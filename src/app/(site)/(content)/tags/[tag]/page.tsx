import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClassicArchive } from "@/components/site/ClassicArchive";
import { PUBLIC_ROUTES } from "@/lib/site-navigation";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ tag: string }> };

function decodeTag(value: string): string {
  try {
    return decodeURIComponent(value).trim();
  } catch {
    return value.trim();
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const tag = decodeTag((await params).tag);
  return { title: `标签：${tag}`, alternates: { canonical: PUBLIC_ROUTES.tag(tag) } };
}

export default async function TagPage({ params }: Props) {
  const tag = decodeTag((await params).tag);
  if (!tag) notFound();
  return <ClassicArchive tag={tag} />;
}
