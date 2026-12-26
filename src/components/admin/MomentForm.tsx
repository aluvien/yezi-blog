"use client";

import { useSiteNotice } from "@/components/site/SiteNotice";
import { toast } from "sonner";
import EditorDraftNotice from "./EditorDraftNotice";
import { useEditorDraft } from "@/hooks/useEditorDraft";
import { isMomentEditorDraft, type MomentEditorDraft } from "@/lib/editor-draft";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { createMomentAction, updateMomentAction } from "@/lib/actions/moments";
import type { Moment } from "@/lib/db";
import MomentImageQueue from "./MomentImageQueue";
import { useMomentImageQueue } from "./useMomentImageQueue";
import { MusicInsertDialog } from "./MusicInsertDialog";
import { parsePostTags } from "@/lib/post-tags";
import { normalizeMomentImageCrops, parseMomentImageCrops, type MomentImageCrops } from "@/lib/moment-image-crops";
import { MomentThumbnailDialog } from "./MomentThumbnailDialog";

function initialImages(moment?: Moment): string[] {
  if (!moment) return [];
  try {
    const value = JSON.parse(moment.images) as unknown;
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

export default function MomentForm({ moment, onSuccess, onCancel, compact, uploadEndpoint = "/api/admin/upload" }: { moment?: Moment; onSuccess?: () => void; onCancel?: () => void; compact?: boolean; uploadEndpoint?: string }) {
  const router = useRouter();
  const notify = useSiteNotice();
  const [content, setContent] = useState(moment?.content ?? "");
  const [tags, setTags] = useState(() => parsePostTags(moment?.tags).join(", "));
  const queue = useMomentImageQueue(initialImages(moment), uploadEndpoint);
  const { images, uploading, failed } = queue;
  const [imageCrops, setImageCrops] = useState<MomentImageCrops>(() => parseMomentImageCrops(moment?.image_crops, initialImages(moment)));
  const [editingImage, setEditingImage] = useState<string | null>(null);
  const [location, setLocation] = useState(moment?.location ?? "");
  const [original, setOriginal] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState("");
  const [musicDialog, setMusicDialog] = useState(false);
  const [pending, startTransition] = useTransition();

  const draft = useEditorDraft<MomentEditorDraft>({
    draftKey: `moment:${moment?.id ?? "new"}`,
    value: { content, tags, images, location, imageCrops: normalizeMomentImageCrops(imageCrops, images) ?? {} },
    initial: { content: moment?.content ?? "", tags: parsePostTags(moment?.tags).join(", "), images: initialImages(moment), location: moment?.location ?? "", imageCrops: parseMomentImageCrops(moment?.image_crops, initialImages(moment)) },
    validate: isMomentEditorDraft,
    restore: value => { setContent(value.content); setTags(value.tags); queue.restore(value.images); setLocation(value.location); setImageCrops(value.imageCrops ?? parseMomentImageCrops(moment?.image_crops, value.images)); },
  });

  function insertMomentMusic(spec: string) {
    setContent((current) => {
      const prefix = current && !current.endsWith("\n") ? "\n" : "";
      return `${current}${prefix}!music ${spec}\n`;
    });
  }

  function useCurrentLocation() {
    if (typeof window === "undefined" || !window.navigator.geolocation) {
      setError("当前浏览器不支持定位，请手动填写城市");
      return;
    }
    const secureContext = window.isSecureContext ?? window.location.protocol === "https:";
    if (!secureContext && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
      setError("定位需要在 HTTPS 页面中使用，请手动填写城市");
      return;
    }
    setLocating(true);
    setError("");
    window.navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          const response = await fetch("/api/admin/moments/reverse-geocode", {
            method: "POST",
            cache: "no-store",
            credentials: "same-origin",
            headers: { "content-type": "application/json", "x-yezi-csrf": "1" },
            // 精确坐标放进 POST 请求体，避免进入浏览器 URL、应用与代理的访问日志。
            body: JSON.stringify({ lat: coords.latitude, lng: coords.longitude }),
          });
          const data = await response.json() as { location?: unknown; error?: unknown };
          if (!response.ok || typeof data.location !== "string" || !data.location.trim()) {
            if (response.status === 401) throw new Error("登录状态已失效，请刷新页面后重试");
            throw new Error(typeof data.error === "string" ? data.error : "未能识别所在地级市，请手动填写");
          }
          setLocation(data.location);
        } catch (reason) {
          setError(reason instanceof Error ? reason.message : "定位服务暂不可用，请手动填写城市");
        } finally {
          setLocating(false);
        }
      },
      (reason) => {
        setLocating(false);
        setError(
          reason.code === reason.PERMISSION_DENIED
            ? "未获得定位权限，请在浏览器设置中允许本站定位后重试"
            : reason.code === reason.TIMEOUT
              ? "定位超时，请检查系统定位服务后重试"
              : "无法获取当前位置，请手动填写城市",
        );
      },
      { enableHighAccuracy: false, timeout: 12_000, maximumAge: 5 * 60_000 },
    );
  }

  function submit() {
    if (uploading || failed) { setError("请等待图片上传完成，并重试或移除失败的图片。"); return; }
    setError("");
    startTransition(async () => {
      try {
        const r = moment
          ? await updateMomentAction(moment.id, { content, images, tags: parsePostTags(tags), location, imageCrops: { ...(normalizeMomentImageCrops(imageCrops, images) ?? {}) } })
          : await createMomentAction({ content, images, tags: parsePostTags(tags), location, imageCrops: { ...(normalizeMomentImageCrops(imageCrops, images) ?? {}) } });
        if (!r.ok) {
          setError(r.error);
          return;
        }
        draft.saved();
        const message = moment ? "絮语已更新" : "絮语已发布";
        if (onSuccess) {
          notify(message);
          onSuccess();
          router.refresh();
        } else {
          toast.success(message);
          router.push("/admin/moments");
          router.refresh();
        }
      } catch { setError("保存失败，请检查网络后重试，浏览器草稿已保留。"); }
    });
  }

  const thumbnailDialog = editingImage && <MomentThumbnailDialog key={editingImage} src={editingImage} crop={imageCrops[editingImage]} single={queue.items.length === 1} onClose={crop => {
    if (crop !== undefined) setImageCrops(current => {
      const next = { ...(normalizeMomentImageCrops(current, images) ?? {}) };
      if (crop === null) delete next[editingImage];
      else next[editingImage] = crop;
      return next;
    });
    setEditingImage(null);
  }} />;

  if (compact) {
    return (
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-2">
        <EditorDraftNotice draft={draft} />
        <textarea
          value={content}
          onChange={(e) => setContent(e.target.value)}
          rows={3}
          className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm leading-6 resize-y"
          placeholder="记录一个絮语…"
        />
        <input
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
          placeholder="标签（可选，多个用逗号分隔）"
          aria-label="絮语标签"
        />
        <div className="flex flex-wrap items-center gap-2">
          <input
            value={location}
            onChange={(event) => { setLocation(event.target.value); setError(""); }}
            className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            placeholder="位置（可选，如杭州市）"
            aria-label="絮语位置"
          />
          <button type="button" onClick={useCurrentLocation} disabled={locating} className="rounded-md border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50 disabled:opacity-50">
            {locating ? "定位中…" : "使用现在位置"}
          </button>
        </div>
        <MomentImageQueue {...queue} compact original={original} setOriginal={setOriginal} edit={setEditingImage} crops={imageCrops} />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMusicDialog(true)}
              className="rounded-md border border-neutral-300 px-3 py-1 text-sm text-neutral-600 hover:bg-neutral-50"
            >
              + 音乐
            </button>
            {moment && onCancel && (
              <button
                type="button"
                onClick={() => { if (draft.confirmLeave()) onCancel?.(); }}
                className="rounded-md border border-neutral-300 px-3 py-1 text-sm text-neutral-600 hover:bg-neutral-50"
              >
                取消
              </button>
            )}
            <button
              type="button"
              disabled={pending || uploading || failed}
              onClick={submit}
              className="rounded-md bg-neutral-900 px-4 py-1 text-sm font-medium text-white disabled:opacity-50"
            >
              {pending ? "保存中…" : moment ? "保存" : "发布"}
            </button>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        {musicDialog && (
          <MusicInsertDialog
            allowFolded
            onClose={(spec) => {
              setMusicDialog(false);
              if (spec) insertMomentMusic(spec);
            }}
          />
        )}
        {thumbnailDialog}
      </fieldset>
    );
  }

  return (
    <fieldset disabled={pending} className="admin-form admin-card admin-form-panel admin-form-stack min-w-0">
      <EditorDraftNotice draft={draft} />
      <label htmlFor="moment-content" className="admin-field-label">絮语内容</label>
      <textarea
        id="moment-content"
        value={content}
        onChange={(e) => setContent(e.target.value)}
        rows={6}
        className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-base leading-6"
        placeholder="记录一个絮语…"
      />
      <input
        value={tags}
        onChange={(e) => setTags(e.target.value)}
        className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-base"
        placeholder="标签（可选，多个用逗号分隔）"
        aria-label="絮语标签"
      />
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={location}
          onChange={(event) => { setLocation(event.target.value); setError(""); }}
          className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-base"
          placeholder="位置（可选，如杭州市）"
          aria-label="絮语位置"
        />
        <button type="button" onClick={useCurrentLocation} disabled={locating} className="rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-600 hover:bg-neutral-50 disabled:opacity-50">
          {locating ? "定位中…" : "使用现在位置"}
        </button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMusicDialog(true)}
          className="rounded-md border border-neutral-300 px-3 py-1 text-sm text-neutral-600 hover:bg-neutral-50"
        >
          + 音乐
        </button>
      </div>
      <MomentImageQueue {...queue} original={original} setOriginal={setOriginal} edit={setEditingImage} crops={imageCrops} />
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button
        type="button"
        disabled={pending || uploading || failed}
        onClick={submit}
        className="admin-button admin-button-primary admin-form-submit disabled:opacity-50"
      >
        {pending ? "保存中…" : moment ? "保存修改" : "发布"}
      </button>
      {musicDialog && (
        <MusicInsertDialog
          allowFolded
          onClose={(spec) => {
            setMusicDialog(false);
            if (spec) insertMomentMusic(spec);
          }}
        />
      )}
      {thumbnailDialog}
    </fieldset>
  );
}
