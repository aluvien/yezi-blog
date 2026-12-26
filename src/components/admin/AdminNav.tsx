"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Bookmark, BookOpen, Database, FileText, GitBranch, Layers3, LayoutDashboard, Trash2, MessageCircle, Music2, Palette, Paperclip, Settings, ShieldCheck, Tags, UserRound, Wind, type LucideIcon } from "lucide-react";

type AdminNavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean; pending?: boolean; match?: string[] };

export const ADMIN_NAV: Array<{ group: string; items: AdminNavItem[] }> = [
  { group: "工作台", items: [{ href: "/admin", label: "后台概览", icon: LayoutDashboard, exact: true }] },
  { group: "知识库", items: [
    { href: "/life?view=mine", label: "打开我的知识库", icon: BookOpen, exact: true },
    { href: "/admin/library", label: "全部资料", icon: Layers3 },
    { href: "/admin/references", label: "收藏文章", icon: Bookmark, match: ["/admin/references", "/admin/capture"] },
    { href: "/admin/topics", label: "主题与标签", icon: Tags, match: ["/admin/topics", "/admin/organize"] },
    { href: "/admin/transfer", label: "导入与导出", icon: Database },
  ] },
  { group: "博客管理", items: [
    { href: "/admin/posts", label: "文章", icon: FileText },
    { href: "/admin/moments", label: "絮语", icon: Wind },
    { href: "/admin/life/display", label: "小记展示", icon: BookOpen },
    { href: "/admin/life/milestones", label: "生活节点", icon: Layers3 },
    { href: "/admin/works", label: "作品", icon: BookOpen },
    { href: "/admin/life/github", label: "GitHub", icon: GitBranch },
    { href: "/admin/categories", label: "分类管理", icon: Tags },
    { href: "/admin/comments", label: "评论管理", icon: MessageCircle, pending: true },
  ] },
  { group: "资源管理", items: [
    { href: "/admin/attachments", label: "附件管理", icon: Paperclip },
    { href: "/admin/trash", label: "回收站", icon: Trash2 },
  ] },
  { group: "系统管理", items: [
    { href: "/admin/settings", label: "站点设置", icon: Settings, exact: true },
    { href: "/admin/settings/music", label: "音乐设置", icon: Music2 },
    { href: "/admin/settings/appearance", label: "外观主题", icon: Palette },
    { href: "/admin/settings/backups", label: "备份恢复", icon: ShieldCheck },
    { href: "/admin/maintenance", label: "数据与维护", icon: Database },
    { href: "/admin/pages/about", label: "关于页面", icon: UserRound },
  ] },
];

function isActive(pathname: string, item: Pick<AdminNavItem, "href" | "exact" | "match">) {
  if (item.exact) return pathname === item.href;
  return (item.match ?? [item.href]).some(prefix => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export function adminLocation(pathname: string) {
  if (pathname === "/admin/capture") return { group: "知识库", label: "快捷收藏" };
  if (pathname === "/admin/organize") return { group: "知识库", label: "辅助整理" };
  if (pathname === "/admin/life") return { group: "博客管理", label: "小记" };
  if (pathname === "/admin/setup") return { group: "工作台", label: "首次设置" };
  for (const group of ADMIN_NAV) {
    const item = group.items.find(item => isActive(pathname, item));
    if (item) return { group: group.group, label: item.label };
  }
  return { group: "工作台", label: "后台管理" };
}

export function AdminNav({ pendingCount = 0, collapsed = false, onNavigate }: { pendingCount?: number; collapsed?: boolean; onNavigate?: () => void }) {
  const pathname = usePathname();
  return <nav className="admin-side-nav" aria-label="后台导航">
    {ADMIN_NAV.map(group => <div className="admin-side-group" key={group.group}>
      <p className={collapsed || group.group === "工作台" ? "sr-only" : "admin-side-group-title"}>{group.group}</p>
      {group.items.map(({ icon: Icon, ...item }) => {
        const active = isActive(pathname, item);
        return <Link key={item.href} href={item.href} title={collapsed ? item.label : undefined} aria-current={active ? "page" : undefined} onClick={onNavigate} className={`admin-side-link${active ? " is-active" : ""}`}>
          <Icon size={18} aria-hidden="true" /><span className={collapsed ? "sr-only" : "admin-side-label"}>{item.label}</span>
          {item.pending && pendingCount > 0 && <span className="admin-nav-count" aria-label={`${pendingCount} 条待审评论`}>{pendingCount > 99 ? "99+" : pendingCount}</span>}
        </Link>;
      })}
    </div>)}
  </nav>;
}
