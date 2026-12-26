"use client";

import { ChangingCount } from "./ChangingCount";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatRelativeTime } from "@/lib/format";
import { site } from "@/lib/site";
import { generatedAvatar } from "@/lib/avatar";
import { replyCommentAction } from "@/lib/actions/comments";
import { SiteImage } from "@/components/site/SiteImage";

export interface CommentItem {
  id: number;
  nickname: string;
  avatar: string;
  content: string;
  created_at: string;
  admin_reply: string | null;
  replied_at: string | null;
}

interface PendingCommentItem {
  id: number;
  nickname: string;
  avatar: string;
  content: string;
  created_at: string;
}

function Avatar({ name, src, noBorder = false }: { name: string; src?: string | null; noBorder?: boolean }) {
  return (
    <div className={`comment-avatar ${src ? "has-avatar" : ""} ${noBorder ? "no-border" : ""}`}>
      {src ? <SiteImage src={src} alt={`${name} 的头像`} fill sizes="40px" className="object-cover" /> : name.charAt(0).toUpperCase()}
    </div>
  );
}

/** 评论区：已审核评论列表 + 提交表单（蜜罐防垃圾、后台审核）。
 *  文章页传 commentCount：渲染标题行（标题 + “写评论”按钮同一行，不额外占高），表单默认折叠，点击展开并滚动到位。
 *  想法页不传 commentCount：无标题行，表单默认展开。
 *  isAdmin（管理员已登录）时每条评论可"回复"：以 UP 主身份就地回复，嵌套展示在该评论下方。 */
export function Comments({
  targetType,
  targetId,
  comments,
  defaultFormCollapsed = false,
  commentCount,
  isAdmin = false,
  authorName = site.author,
  authorAvatar,
  authorAvatarNoBorder = false,
  onReplied,
}: {
  targetType: "post" | "moment";
  targetId: number;
  comments: CommentItem[];
  defaultFormCollapsed?: boolean;
  commentCount?: number;
  isAdmin?: boolean;
  authorName?: string;
  authorAvatar?: string | null;
  authorAvatarNoBorder?: boolean;
  onReplied?: () => void;
}) {
  const router = useRouter();
  const [nickname, setNickname] = useState("");
  const [email, setEmail] = useState("");
  const [profileUrl, setProfileUrl] = useState("");
  const [content, setContent] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [submittedComments, setSubmittedComments] = useState<PendingCommentItem[]>([]);
  const [formCollapsed, setFormCollapsed] = useState(defaultFormCollapsed);
  const formRef = useRef<HTMLFormElement>(null);
  // 管理员就地回复：当前正在回复的评论 id、输入内容与提交态
  const [replyingTo, setReplyingTo] = useState<number | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyError, setReplyError] = useState("");
  const [replying, startTransition] = useTransition();

  async function submitReply(commentId: number) {
    const text = replyText.trim();
    if (!text || replying) return;
    setReplyError("");
    startTransition(async () => {
      const result = await replyCommentAction(commentId, text);
      if (!result.ok) {
        setReplyError(result.error);
        return;
      }
      setReplyingTo(null);
      setReplyText("");
      if (onReplied) onReplied();
      else router.refresh();
    });
  }

  function openReply(commentId: number) {
    setReplyText("");
    setReplyError("");
    setReplyingTo(commentId);
  }

  function cancelReply() {
    setReplyingTo(null);
    setReplyText("");
    setReplyError("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setMessage(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          target_type: targetType,
          target_id: targetId,
          nickname: nickname.trim(),
          email: email.trim(),
          website_url: profileUrl.trim(),
          content: content.trim(),
          website,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        message?: string;
        comment?: PendingCommentItem;
      };
      if (res.status === 201) {
        setMessage({ ok: true, text: "评论已提交，将在审核后展示。" });
        if (data.comment) {
          setSubmittedComments((current) => [...current, {
            ...data.comment!,
            avatar: data.comment!.avatar || generatedAvatar(`comment:${data.comment!.id}:${data.comment!.nickname.trim().toLowerCase()}`),
          }]);
        }
        setContent("");
      } else if (res.status === 429) {
        setMessage({ ok: false, text: "发布太频繁，请稍后再试。" });
      } else {
        setMessage({ ok: false, text: data.error ?? "提交失败，请稍后再试。" });
      }
    } catch {
      setMessage({ ok: false, text: "网络错误，请稍后再试。" });
    } finally {
      setSubmitting(false);
    }
  }

  function expandForm() {
    setFormCollapsed(false);
    // 表单在列表下方，展开后平滑滚动到表单（scrollIntoView 会自动找最近的滚动祖先，桌面端即 .site-main）
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  }

  const inputCls = "comment-field";
  const showHeader = commentCount !== undefined;
  // 头部计数与下方列表保持一致：已审核评论 + 本次会话刚提交（待审核）的评论
  const shownCount = showHeader ? commentCount! + submittedComments.length : 0;

  return (
    <section className="comments-content">
      {showHeader && (
        <div className="comment-header-row mb-5 flex items-center justify-between gap-3">
          <h2 className="comments-title" style={{ margin: 0, lineHeight: 1 }}>
            {shownCount > 0 ? <><ChangingCount value={shownCount} /> 条精选留言</> : "还没有留言"}
          </h2>
          {formCollapsed ? (
            <button
              type="button"
              onClick={expandForm}
              aria-expanded="false"
              className="inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 text-[13px] leading-none text-muted transition-colors hover:bg-soft hover:text-accent"
            >
              <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" />
                <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
              </svg>
              写评论
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setFormCollapsed(true)}
              aria-expanded="true"
              className="inline-flex shrink-0 items-center rounded px-2 py-0.5 text-[13px] leading-none text-muted transition-colors hover:bg-soft hover:text-accent"
            >
              收起
            </button>
          )}
        </div>
      )}

      {/* 评论列表（常显，提供社会证明） */}
      {(comments.length > 0 || submittedComments.length > 0) && (
        <ul className="comments-list">
          {comments.map((c) => (
            <li key={c.id} className="comment-item">
              <Avatar name={c.nickname} src={c.avatar} />
              <div className="comment-body">
                <div className="comment-meta">
                  <span className="comment-author">{c.nickname}</span>
                  <span className="comment-time">{formatRelativeTime(c.created_at)}</span>
                  {isAdmin && replyingTo !== c.id && (
                    <button type="button" className="comment-reply-btn" onClick={() => openReply(c.id)}>
                      回复
                    </button>
                  )}
                </div>
                <div className="comment-content">{c.content}</div>
                {c.admin_reply && (
                  <div className="comment-children">
                    <div className="comment-item comment-item-reply">
                      <Avatar name={authorName} src={authorAvatar} noBorder={authorAvatarNoBorder} />
                      <div className="comment-body">
                        <div className="comment-meta">
                          <span className="comment-author">{authorName}</span>
                          <span className="comment-author-badge">UP主</span>
                          {c.replied_at && <span className="comment-time">{formatRelativeTime(c.replied_at)}</span>}
                        </div>
                        <div className="comment-content">{c.admin_reply}</div>
                      </div>
                    </div>
                  </div>
                )}
                {isAdmin && replyingTo === c.id && (
                  <form
                    className="comment-reply-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitReply(c.id);
                    }}
                  >
                    <textarea
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="以 UP 主身份回复…"
                      maxLength={1000}
                      rows={2}
                      autoFocus
                      className="comment-field"
                    />
                    {replyError && <p className="comment-reply-error">{replyError}</p>}
                    <div className="comment-reply-actions">
                      <button type="button" onClick={cancelReply} className="comment-reply-cancel">取消</button>
                      <button type="submit" disabled={replying} className="comment-reply-submit">{replying ? "回复中…" : "回复"}</button>
                    </div>
                  </form>
                )}
              </div>
            </li>
          ))}
          {submittedComments.map((comment) => (
            <li key={`pending-${comment.id}`} className="comment-item is-pending">
              <Avatar name={comment.nickname} src={comment.avatar} />
              <div className="comment-body">
                <div className="comment-meta">
                  <span className="comment-author">{comment.nickname}</span>
                  <span className="comment-status">待审核，仅你本次可见</span>
                  <span className="comment-time">刚刚</span>
                </div>
                <div className="comment-content">{comment.content}</div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* 表单：折叠时隐藏，展开后显示在列表下方 */}
      {!formCollapsed && (
        <form ref={formRef} onSubmit={handleSubmit} className="comments-form">
          <div className="absolute -left-[10000px] h-px w-px overflow-hidden" aria-hidden="true">
            <label htmlFor={`website-${targetType}-${targetId}`}>网站</label>
            <input
              id={`website-${targetType}-${targetId}`}
              name="website_url"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
              tabIndex={-1}
              autoComplete="off"
            />
          </div>
          <div className="comment-form-row comment-form-row--identity">
            <input
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              placeholder="昵称（必填）"
              maxLength={30}
              required
              className={inputCls}
            />
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="邮箱（选填，用于头像，不公开）"
              type="email"
              maxLength={100}
              className={inputCls}
            />
          </div>
          <div className="comment-form-row comment-form-row--website">
            <input
              value={profileUrl}
              onChange={(e) => setProfileUrl(e.target.value)}
              placeholder="网站（选填）"
              type="url"
              maxLength={200}
              className={inputCls}
            />
          </div>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder="写下你的想法…"
            maxLength={1000}
            required
            rows={4}
            className={`${inputCls} resize-y`}
          />
          <div className="comment-form-actions">
            <button
              type="submit"
              disabled={submitting}
              className="comment-submit"
            >
              {submitting ? "提交中…" : "提交"}
            </button>
          </div>
          {message && (
            <p role={message.ok ? "status" : "alert"} className={`comment-form-message ${message.ok ? "is-success" : "is-error"}`}>{message.text}</p>
          )}
        </form>
      )}
    </section>
  );
}
