"use client";

import { useEffect, useRef, useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import { uploadImage } from "./ImageUpload";

export const MAX_MOMENT_IMAGES = 9;
const CONCURRENCY = 2;
const ACCEPTED = ["image/jpeg", "image/png", "image/webp", "image/gif"];
export const MOMENT_ACCEPT = ACCEPTED.join(",");

type LocalImage = { id: string; preview: string; file: File; original: boolean; status: "uploading" | "failed"; error?: string };
export type MomentImageItem = LocalImage | { id: string; path: string; status: "done" };

function savedItems(paths: string[]): MomentImageItem[] {
  return paths.map((path, index) => ({ id: `saved-${index}`, path, status: "done" }));
}

export function useMomentImageQueue(initial: string[], endpoint: string) {
  const [items, setItems] = useState(() => savedItems(initial));
  const itemsRef = useRef(items);
  const uploads = useRef(new Map<string, AbortController>());
  const nextId = useRef(0);
  const [notice, setNotice] = useState("");

  function replace(next: MomentImageItem[]) {
    itemsRef.current = next;
    setItems(next);
  }

  function dispose(item: MomentImageItem) {
    if (item.status === "done") return;
    uploads.current.get(item.id)?.abort();
    URL.revokeObjectURL(item.preview);
  }

  useEffect(() => () => { itemsRef.current.forEach(dispose); }, []);

  // Keep selection order independent of upload completion. Limit simultaneous
  // canvas decodes and requests, particularly for nine full-size phone photos.
  function pump() {
    for (const item of itemsRef.current) {
      if (uploads.current.size >= CONCURRENCY) break;
      if (item.status !== "uploading" || uploads.current.has(item.id)) continue;
      const controller = new AbortController();
      uploads.current.set(item.id, controller);
      void uploadImage(item.file, item.original, endpoint, controller.signal).then(path => {
        if (controller.signal.aborted) return;
        if (!path?.trim()) throw new Error("上传服务未返回图片地址");
        URL.revokeObjectURL(item.preview);
        replace(itemsRef.current.map(entry => entry.id === item.id ? { id: item.id, path, status: "done" } : entry));
      }).catch(error => {
        if (controller.signal.aborted) return;
        const message = error instanceof Error ? error.message : "上传失败";
        replace(itemsRef.current.map(entry => entry.id === item.id ? { ...item, status: "failed", error: message } : entry));
      }).finally(() => {
        uploads.current.delete(item.id);
        if (!controller.signal.aborted) pump();
      });
    }
  }

  function add(files: File[], original: boolean) {
    const available = Math.max(0, MAX_MOMENT_IMAGES - itemsRef.current.length);
    const selected = files.filter(file => ACCEPTED.includes(file.type));
    const added: LocalImage[] = selected.slice(0, available).map(file => ({
      id: `upload-${++nextId.current}`, file, original, preview: URL.createObjectURL(file), status: "uploading",
    }));
    setNotice([
      selected.length > available && `最多只能选择 ${MAX_MOMENT_IMAGES} 张图片，超出的图片未添加`,
      selected.length !== files.length && "仅支持 JPEG、PNG、WebP 或 GIF 图片",
    ].filter(Boolean).join("。"));
    replace([...itemsRef.current, ...added]);
    pump();
  }

  function remove(id: string) {
    const item = itemsRef.current.find(entry => entry.id === id);
    if (!item) return;
    dispose(item);
    uploads.current.delete(id);
    replace(itemsRef.current.filter(entry => entry.id !== id));
    setNotice("");
    pump();
  }

  function retry(id: string) {
    replace(itemsRef.current.map(item => item.id === id && item.status === "failed"
      ? { ...item, status: "uploading", error: undefined } : item));
    pump();
  }

  function reorder(active: string, over: string) {
    const current = itemsRef.current;
    const from = current.findIndex(item => item.id === active);
    const to = current.findIndex(item => item.id === over);
    if (from >= 0 && to >= 0) replace(arrayMove(current, from, to));
  }

  function restore(paths: string[]) {
    itemsRef.current.forEach(dispose);
    uploads.current.clear();
    setNotice("");
    replace(savedItems(paths));
  }

  return {
    items, images: items.flatMap(item => item.status === "done" ? [item.path] : []),
    add, remove, retry, reorder, restore, notice,
    uploading: items.some(item => item.status === "uploading"),
    failed: items.some(item => item.status === "failed"),
  };
}
