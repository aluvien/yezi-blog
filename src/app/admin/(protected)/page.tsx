import Link from "next/link";
import { redirect } from "next/navigation";
import { hasPendingFirstRunSetup } from "@/lib/first-run-setup";
import { Activity, ArrowRight, ChevronRight, FileText, GitBranch, MessageCircle, Music2, Paperclip, Plus, ShieldCheck, Wind } from "lucide-react";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import { lastBackupTimestamp } from "@/lib/backup";
import { countAttachments, countMoments, countPendingComments, countPosts, listRecentlyEditedPosts } from "@/lib/db";
import { deployedBuildCommit } from "@/lib/deploy-build";
import { formatDate, formatDateOnly } from "@/lib/format";
import { getQQMusicHealthAlertState } from "@/lib/qq-music-health";

export const dynamic = "force-dynamic";

const musicLabels = {
  healthy: "上次检测正常",
  missing_session: "未登录",
  expired: "登录已失效",
  unavailable: "服务不可用",
  unverified: "尚未确认",
  playback_unavailable: "已登录 · 播放异常",
};

export default function AdminDashboard() {
  if (hasPendingFirstRunSetup()) redirect("/admin/setup");
  const pending = countPendingComments();
  const recentPosts = listRecentlyEditedPosts();
  const music = getQQMusicHealthAlertState();
  const commit = deployedBuildCommit();
  let backupLabel = "暂无本地备份";
  try {
    const backupTime = lastBackupTimestamp();
    if (backupTime !== null) backupLabel = formatDate(new Date(backupTime).toISOString());
  } catch {
    backupLabel = "暂时无法读取备份记录";
  }
  const stats = [
    { label: "文章", count: countPosts(), href: "/admin/posts", icon: FileText },
    { label: "絮语", count: countMoments(), href: "/admin/moments", icon: Wind },
    { label: "附件", count: countAttachments(), href: "/admin/attachments", icon: Paperclip },
  ];

  return (
    <div className="admin-page admin-dashboard flex flex-col">
      <AdminPageHeader title="后台概览" actions={
        <>
          <Link href="/admin/moments/new" className="admin-button admin-button-secondary"><Wind aria-hidden="true" size={16} />写絮语</Link>
          <Link href="/admin/posts/new" className="admin-button admin-button-primary"><Plus aria-hidden="true" size={16} />写文章</Link>
        </>
      } />

      <div className="admin-card admin-dashboard-stats" role="group" aria-label="内容统计">
        {stats.map(({ label, count, href, icon: Icon }) => (
          <Link href={href} key={label}>
            <span className="admin-dashboard-icon"><Icon size={17} aria-hidden="true" /></span>
            <span className="admin-dashboard-stat-label">{label}<strong>{count}</strong></span>
          </Link>
        ))}
      </div>

      <div className="admin-dashboard-grid">
        <div className="admin-dashboard-column">
          <section className="admin-card" aria-labelledby="admin-recent-heading">
            <div className="admin-section-heading">
              <h2 id="admin-recent-heading">最近编辑</h2>
              <Link href="/admin/posts">全部文章 <ArrowRight size={14} aria-hidden="true" /></Link>
            </div>
            {recentPosts.length ? (
              <ul className="admin-recent-list">
                {recentPosts.map(post => (
                  <li key={post.id}>
                    <Link href={`/admin/posts/${post.id}/edit`}>
                      <FileText className="admin-row-icon" size={16} aria-hidden="true" />
                      <div className="admin-row-copy">
                        <strong>{post.title}</strong>
                        <small><time dateTime={post.updated_at}>{formatDateOnly(post.updated_at)}</time>{post.category && ` · ${post.category}`}</small>
                      </div>
                      <span className={`admin-status-tag${post.status === "published" ? " is-good" : ""}`}>{post.status === "published" ? "已发布" : "草稿"}</span>
                      <ChevronRight className="admin-row-icon" size={15} aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="admin-dashboard-empty">还没有文章</p>}
          </section>
          {pending > 0 && (
            <Link href="/admin/comments" className="admin-card admin-pending-banner">
              <span className="admin-dashboard-icon"><MessageCircle size={17} aria-hidden="true" /></span>
              <span className="admin-row-copy"><strong>{pending} 条评论待审核</strong><small>查看新留言</small></span>
              <ArrowRight size={15} aria-hidden="true" />
            </Link>
          )}
        </div>

        <section className="admin-card admin-site-status" aria-labelledby="admin-site-status-heading">
          <div className="admin-section-heading">
            <h2 id="admin-site-status-heading">站点状态</h2>
            <Activity aria-hidden="true" size={16} />
          </div>
          <Link className="admin-site-fact" href="/admin/settings">
            <span className="admin-dashboard-icon"><GitBranch aria-hidden="true" size={16} /></span>
            <span className="admin-row-copy"><strong>GitHub 版本</strong><small>{commit === "development" ? "开发环境" : <span className="font-mono">{commit.slice(0, 7)}</span>}</small></span>
            {commit !== "development" && <span className="admin-status-tag is-good">运行中</span>}
          </Link>
          <Link className="admin-site-fact" href="/admin/settings/music">
            <span className="admin-dashboard-icon"><Music2 aria-hidden="true" size={16} /></span>
            <span className="admin-row-copy"><strong>QQ 音乐</strong><small>{music.lastStatus ? musicLabels[music.lastStatus] : "暂无检测记录"}</small></span>
            {music.lastStatus === "healthy" && <span className="admin-status-dot" aria-hidden="true" />}
          </Link>
          <Link className="admin-site-fact" href="/admin/settings/backups">
            <span className="admin-dashboard-icon"><ShieldCheck aria-hidden="true" size={16} /></span>
            <span className="admin-row-copy"><strong>数据库备份</strong><small>{backupLabel}</small></span>
          </Link>
          <Link className="admin-site-status-link" href="/admin/settings">管理站点 <ArrowRight size={14} aria-hidden="true" /></Link>
        </section>
      </div>
    </div>
  );
}
