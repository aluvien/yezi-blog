"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Plus, Search, X } from "lucide-react";
import {
  addReferenceRelationAction, editReferenceAction, removeReferenceRelationAction, searchReferenceTargetsAction,
} from "@/lib/actions/references";
import type { ReferenceEdit, referenceEditDefaults } from "@/lib/admin/reference-management";
import type { ReferenceTargetType } from "@/lib/db/types";
import styles from "./ReferenceLibrary.module.css";

type Details = NonNullable<ReturnType<typeof referenceEditDefaults>>;
type Topic = { id: number; name: string };
const targetLabels: Record<ReferenceTargetType, string> = {
  post: "文章", life_event: "生活节点", work: "作品", github_repository: "GitHub",
};

function ReferenceRelations({ id, relations, linkedTitles }: {
  id: number;
  relations: Details["relations"];
  linkedTitles: string | null;
}) {
  const router = useRouter();
  const [type, setType] = useState<ReferenceTargetType>("post");
  const [targets, setTargets] = useState<Array<{ id: number; title: string }> | null>(null);
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const keyword = String(new FormData(event.currentTarget).get("keyword") ?? "");
    setMessage("");
    startTransition(async () => {
      try {
        setTargets(await searchReferenceTargetsAction(type, keyword));
      } catch {
        setMessage("搜索失败，请稍后重试");
      }
    });
  }

  function changeRelation(targetType: ReferenceTargetType, targetId: number, remove: boolean) {
    const input = { reference_id: id, target_type: targetType, target_id: targetId };
    setMessage("");
    startTransition(async () => {
      try {
        const result = remove ? await removeReferenceRelationAction(input) : await addReferenceRelationAction(input);
        if (result.ok) {
          setTargets(null);
          router.refresh();
        } else setMessage(result.error);
      } catch {
        setMessage("更新关联失败，请重试");
      }
    });
  }

  return (
    <section className={styles.detailSection}>
      <h3>关联内容</h3>
      {linkedTitles && <p>已引用此收藏的文章 · {linkedTitles}</p>}
      {relations.map(relation => (
        <div key={relation.id} className={styles.relation}>
          <span>{targetLabels[relation.target_type]} · {relation.title}</span>
          <button type="button" aria-label={`移除关联 ${relation.title}`} disabled={pending} onClick={() => changeRelation(relation.target_type, relation.target_id, true)}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ))}
      <form className={styles.relationSearch} onSubmit={search}>
        <select aria-label="关联类型" value={type} disabled={pending} onChange={event => {
          setType(event.target.value as ReferenceTargetType);
          setTargets(null);
          setMessage("");
        }}>
          {Object.entries(targetLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <input name="keyword" placeholder="搜索标题或仓库名" aria-label="搜索关联内容" maxLength={120} />
        <button type="submit" disabled={pending} className="admin-button admin-button-secondary"><Search size={15} aria-hidden="true" />搜索</button>
      </form>
      {targets && (targets.length ? (
        <ul className={styles.relationResults}>
          {targets.map(target => {
            const linked = relations.some(relation => relation.target_type === type && relation.target_id === target.id);
            return <li key={target.id} className={styles.relation}>
              <span>{target.title}</span>
              <button type="button" disabled={pending || linked} onClick={() => changeRelation(type, target.id, false)}>
                {linked ? "已关联" : <><Plus size={15} aria-hidden="true" />关联</>}
              </button>
            </li>;
          })}
        </ul>
      ) : <p>没有匹配的内容</p>)}
      {message && <p role="alert" className={styles.error}>{message}</p>}
    </section>
  );
}

export default function ReferenceCollectionEditor({ details, categories, tagOptions, topics }: {
  details: Details;
  categories: string[];
  tagOptions: string[];
  topics: Topic[];
}) {
  const { item, tags, topicIds, relations } = details;
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const edit: ReferenceEdit = {};
    for (const field of ["category", "tags", "note", "recommendation"] as const) {
      const value = String(form.get(field) ?? "");
      if (value !== (field === "tags" ? tags : item[field])) edit[field] = value;
    }
    const visibility = form.get("visibility");
    if (visibility !== item.visibility && (visibility === "private" || visibility === "public")) edit.visibility = visibility;
    const nextIds = form.getAll("topic").map(Number);
    if (nextIds.length !== topicIds.length || nextIds.some(id => !topicIds.includes(id))) edit.topicIds = nextIds;
    if (!Object.keys(edit).length) {
      setMessage("收藏信息已保存");
      return;
    }
    setMessage("");
    startTransition(async () => {
      try {
        const result = await editReferenceAction(item.id, edit);
        if (result.ok) {
          setMessage("已保存");
          router.refresh();
        } else setMessage(result.error);
      } catch {
        setMessage("保存失败，请重试");
      }
    });
  }

  return (
    <>
      <form className={styles.editor} onSubmit={save} onChange={() => setMessage("")}>
        <div className={styles.editorGrid}>
          <label>分类
            <select name="category" defaultValue={item.category}>
              <option value="">未分类</option>
              {categories.map(category => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <label>标签
            <input name="tags" defaultValue={tags} maxLength={1000} placeholder="逗号分隔" list="reference-tag-options" />
          </label>
          <datalist id="reference-tag-options">
            {tagOptions.map(tag => <option key={tag} value={tag} />)}
          </datalist>
        </div>
        <fieldset className={styles.topics}>
          <legend>主题</legend>
          {topics.length ? topics.map(topic => (
            <label key={topic.id}><input type="checkbox" name="topic" value={topic.id} defaultChecked={topicIds.includes(topic.id)} />{topic.name}</label>
          )) : <Link href="/admin/topics">创建主题</Link>}
        </fieldset>
        <label>私人备注
          <textarea name="note" defaultValue={item.note} rows={3} maxLength={2000} placeholder="记录收藏原因、想法或用途" />
        </label>
        <label>推荐语
          <textarea name="recommendation" defaultValue={item.recommendation} rows={2} maxLength={600} placeholder="公开收藏时向读者推荐这篇文章" />
        </label>
        <div className={styles.save}>
          <label>可见性
            <select name="visibility" defaultValue={item.visibility}>
              <option value="private">私密</option>
              <option value="public">公开</option>
            </select>
          </label>
          {message && <span role="status">{message}</span>}
          <button type="submit" disabled={pending} className="admin-button admin-button-primary">{pending ? "保存中…" : "保存修改"}</button>
        </div>
      </form>
      <ReferenceRelations id={item.id} relations={relations} linkedTitles={item.linked_post_titles} />
    </>
  );
}
