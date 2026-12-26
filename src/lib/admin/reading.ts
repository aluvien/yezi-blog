import { db } from "@/lib/db";
import { now } from "@/lib/db/core";

export type Annotation = { id: number; contentHash: string; start: number; quote: string; note: string };

export function readingState(referenceId: number, contentHash: string) {
  const position = db
    .prepare(
      `
    SELECT progress, updated_at AS updatedAt FROM reference_reading WHERE reference_id = ? AND content_hash = ?
  `,
    )
    .get(referenceId, contentHash) as { progress: number; updatedAt: string } | undefined;
  const annotations = db
    .prepare(
      `
    SELECT id, content_hash AS contentHash, start_offset AS start, quote, note
    FROM reference_annotations WHERE reference_id = ? ORDER BY id DESC
  `,
    )
    .all(referenceId) as Annotation[];
  return { position, annotations };
}

function currentArchive(referenceId: number, contentHash: string) {
  return !!db
    .prepare(
      `SELECT 1 FROM reference_library r
    JOIN article_reference_archives a ON a.canonical_url=r.canonical_url OR a.url=r.url
    WHERE r.id=? AND a.content_hash=? LIMIT 1`,
    )
    .get(referenceId, contentHash);
}

export function saveReadingProgress(referenceId: number, contentHash: string, progress: number) {
  if (!Number.isFinite(progress) || progress < 0 || progress > 1 || !currentArchive(referenceId, contentHash)) return false;
  db.prepare(
    `
    INSERT INTO reference_reading (reference_id, content_hash, progress, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(reference_id) DO UPDATE SET content_hash=excluded.content_hash, progress=excluded.progress, updated_at=excluded.updated_at
  `,
  ).run(referenceId, contentHash, progress, now());
  return true;
}

export function addAnnotation(referenceId: number, annotation: Omit<Annotation, "id">): Annotation | null {
  const { contentHash, start, quote, note } = annotation;
  if (
    !Number.isSafeInteger(start) ||
    start < 0 ||
    typeof quote !== "string" ||
    !quote.trim() ||
    quote.length > 2000 ||
    typeof note !== "string" ||
    note.length > 2000 ||
    !currentArchive(referenceId, contentHash)
  )
    return null;
  const result = db
    .prepare(
      `
    INSERT INTO reference_annotations (reference_id, content_hash, start_offset, quote, note, created_at) VALUES (?, ?, ?, ?, ?, ?)
  `,
    )
    .run(referenceId, contentHash, start, quote, note.trim(), now());
  return { id: Number(result.lastInsertRowid), contentHash, start, quote, note: note.trim() };
}

export function removeAnnotation(referenceId: number, id: number) {
  return (
    db.prepare("DELETE FROM reference_annotations WHERE reference_id = ? AND id = ?").run(referenceId, id).changes === 1
  );
}
