"use client";

import { useId, useRef, useState } from "react";
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, rectSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripHorizontal, ImagePlus, RotateCw, X } from "lucide-react";
import { momentImageCropStyle, type MomentImageCrops } from "@/lib/moment-image-crops";
import { MAX_MOMENT_IMAGES, MOMENT_ACCEPT, type MomentImageItem, type useMomentImageQueue } from "./useMomentImageQueue";
import styles from "./MomentImageQueue.module.css";

type Props = Pick<ReturnType<typeof useMomentImageQueue>, "items" | "add" | "remove" | "retry" | "reorder" | "notice"> & {
  compact?: boolean;
  original: boolean;
  setOriginal: (value: boolean) => void;
  edit: (path: string) => void;
  crops: MomentImageCrops;
};

function SortableImage({ item, index, remove, edit, crops, sortable }: Pick<Props, "remove" | "edit" | "crops"> & {
  item: MomentImageItem; index: number; sortable: boolean;
}) {
  const { attributes, listeners, setActivatorNodeRef, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id });
  const path = item.status === "done" ? item.path : "";
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={styles.tile} data-dragging={isDragging || undefined}>
      <button type="button" disabled={!path} onClick={() => edit(path)} aria-label={`编辑图片 ${index + 1} 的缩略图`}
        title="编辑缩略图" className={styles.preview}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={item.status === "done" ? item.path : item.preview} alt={`图片 ${index + 1}`} draggable={false}
          style={path ? momentImageCropStyle(crops[path]) : undefined} />
        {item.status !== "done" && <span>{item.status === "uploading" ? "上传中…" : "上传失败"}</span>}
      </button>
      <button type="button" onClick={() => remove(item.id)} aria-label={`移除图片 ${index + 1}`} className={styles.remove}>
        <X size={14} aria-hidden />
      </button>
      {sortable && <button ref={setActivatorNodeRef} type="button" {...attributes} {...listeners}
        aria-label={`排序图片 ${index + 1}`} title="拖动排序" className={styles.grip}>
        <GripHorizontal size={16} aria-hidden />{index + 1}
      </button>}
    </div>
  );
}

export default function MomentImageQueue(props: Props) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [draggingFiles, setDraggingFiles] = useState(false);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 350, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const { items, original, add } = props;
  const position = (id: string | number) => items.findIndex(item => item.id === id) + 1;
  const full = items.length >= MAX_MOMENT_IMAGES;
  return (
    <div className={styles.queue} data-compact={props.compact || undefined} data-drag={draggingFiles || undefined}
      onDragOver={event => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDraggingFiles(true);
      }}
      onDragLeave={event => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDraggingFiles(false);
      }}
      onDrop={event => {
        event.preventDefault();
        setDraggingFiles(false);
        if (event.dataTransfer.files.length && !input.current?.matches(":disabled")) add(Array.from(event.dataTransfer.files), original);
      }}>
      <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} accessibility={{
        screenReaderInstructions: { draggable: "按空格键拿起图片，使用方向键移动，空格键放下，Esc 取消。" },
        announcements: {
          onDragStart: ({ active }) => `已拿起图片 ${position(active.id)}`,
          onDragOver: ({ over }) => over ? `移动到第 ${position(over.id)} 张` : "已移出图片区域",
          onDragEnd: ({ over }) => over ? `已放到第 ${position(over.id)} 张` : "排序已取消",
          onDragCancel: () => "排序已取消",
        },
      }} onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id) props.reorder(String(active.id), String(over.id));
      }}>
        <SortableContext items={items.map(item => item.id)} strategy={rectSortingStrategy}>
          <div className={styles.grid}>
            {items.map((item, index) => <SortableImage key={item.id} item={item} index={index} sortable={items.length > 1}
              remove={props.remove} edit={props.edit} crops={props.crops} />)}
            {!props.compact && !full && <button type="button" onClick={() => input.current?.click()} className={styles.add} aria-label="+ 图片">
              <ImagePlus size={20} aria-hidden />添加图片
            </button>}
          </div>
        </SortableContext>
      </DndContext>
      <div className={styles.controls}>
        <span aria-live="polite">最多 {MAX_MOMENT_IMAGES} 张，已选 {items.length} 张</span>
        <label><input type="checkbox" checked={original} onChange={event => props.setOriginal(event.target.checked)} />保留原图{!props.compact && "（不压缩）"}</label>
        {props.compact && <button type="button" disabled={full} onClick={() => input.current?.click()} className={styles.compactAdd}>+ 图片</button>}
      </div>
      <input ref={input} type="file" multiple accept={MOMENT_ACCEPT} hidden onChange={event => {
        add(Array.from(event.target.files ?? []), original);
        event.target.value = "";
      }} />
      <p className={styles.hint}>
        {items.length ? "点击图片编辑缩略图" : "可将图片拖到这里"}
        {items.length > 1 && " · 长按手柄拖动排序"}
      </p>
      {props.notice && <p role="status" className={styles.error}>{props.notice}</p>}
      {items.map((item, index) => item.status === "failed" && (
        <div key={item.id} role="alert" className={styles.error}>
          <span>第 {index + 1} 张 · <span>{item.error}</span></span>
          <button type="button" onClick={() => props.retry(item.id)}><RotateCw size={13} aria-hidden />重试</button>
        </div>
      ))}
      {items.some(item => item.status === "failed") && <p className={styles.hint}>请重试或移除失败的图片。浏览器草稿只保存已上传的图片。</p>}
    </div>
  );
}
