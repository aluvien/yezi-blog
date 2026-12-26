import { BASE_SCHEMA_SQL } from "./schema";
import type Database from "better-sqlite3";

export const contentTables = {
  note: "notes",
  post: "posts",
  moment: "moments",
  life_event: "life_events",
  work: "works",
  github_repository: "github_repositories",
  reference: "reference_library",
} as const;

export function addKnowledgeLibrary(db: Database.Database) {
  db.exec(BASE_SCHEMA_SQL);
  // Only pre-migration cards were public. Future inserts, including draft citations, stay private.
  db.exec(`
    ALTER TABLE reference_library ADD COLUMN visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private','public'));
    UPDATE reference_library SET visibility='public';
    ALTER TABLE reference_library ADD COLUMN recommendation TEXT NOT NULL DEFAULT '';
    ALTER TABLE reference_library ADD COLUMN parse_status TEXT NOT NULL DEFAULT 'ready' CHECK (parse_status IN ('ready','pending','failed'));
    ALTER TABLE reference_library ADD COLUMN parse_error TEXT NOT NULL DEFAULT '';
    CREATE INDEX idx_library_visibility_saved ON reference_library(visibility,saved_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS idx_library_url ON reference_library(url);
    CREATE INDEX IF NOT EXISTS idx_archive_url ON article_reference_archives(url);
    CREATE INDEX IF NOT EXISTS idx_archive_jobs_url_time ON article_reference_archive_jobs(url,updated_at DESC);
    CREATE INDEX idx_reference_source ON reference_library(source_name);
    CREATE INDEX idx_reference_status ON reference_library(status,saved_at DESC);
    CREATE INDEX idx_reference_time ON reference_library(coalesce(nullif(saved_at,''),created_at) DESC,id DESC);
    CREATE VIRTUAL TABLE archive_search USING fts5(reader_text,content='article_reference_archives',tokenize='trigram');
    INSERT INTO archive_search(archive_search) VALUES('rebuild');
    CREATE TRIGGER archive_search_insert AFTER INSERT ON article_reference_archives BEGIN
      INSERT INTO archive_search(rowid,reader_text) VALUES(new.rowid,new.reader_text);
    END;
    CREATE TRIGGER archive_search_delete AFTER DELETE ON article_reference_archives BEGIN
      INSERT INTO archive_search(archive_search,rowid,reader_text) VALUES('delete',old.rowid,old.reader_text);
    END;
    CREATE TRIGGER archive_search_update AFTER UPDATE OF reader_text ON article_reference_archives
    WHEN old.reader_text IS NOT new.reader_text BEGIN
      INSERT INTO archive_search(archive_search,rowid,reader_text) VALUES('delete',old.rowid,old.reader_text);
      INSERT INTO archive_search(rowid,reader_text) VALUES(new.rowid,new.reader_text);
    END;
    CREATE TABLE topics (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, slug TEXT NOT NULL UNIQUE,
      visibility TEXT NOT NULL DEFAULT 'private' CHECK(visibility IN ('private','public')), sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE topic_items (
      topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('post','moment','reference','work','life_event','github_repository')),
      item_id INTEGER NOT NULL, PRIMARY KEY(topic_id,type,item_id)
    ) WITHOUT ROWID;
    CREATE INDEX idx_item_topics ON topic_items(type,item_id,topic_id);
    CREATE TABLE content_trash (
      id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT NOT NULL, title TEXT NOT NULL, payload TEXT NOT NULL, deleted_at TEXT NOT NULL
    );
    CREATE TABLE editor_revisions (id INTEGER PRIMARY KEY AUTOINCREMENT, draft_key TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE, saved_at TEXT NOT NULL, committed INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL);
    CREATE INDEX idx_editor_revisions_key ON editor_revisions(draft_key,id DESC);
    CREATE TABLE reference_reading (reference_id INTEGER PRIMARY KEY REFERENCES reference_library(id) ON DELETE CASCADE, content_hash TEXT NOT NULL, progress REAL NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE reference_annotations (id INTEGER PRIMARY KEY AUTOINCREMENT, reference_id INTEGER NOT NULL REFERENCES reference_library(id) ON DELETE CASCADE, content_hash TEXT NOT NULL, start_offset INTEGER NOT NULL, quote TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    CREATE INDEX idx_reference_annotations_ref ON reference_annotations(reference_id,id DESC);
  `);
  for (const [type, table] of Object.entries(contentTables)) {
    if (type === "note") continue;
    db.exec(`CREATE TRIGGER cleanup_topics_${table} AFTER DELETE ON ${table} BEGIN
      DELETE FROM topic_items WHERE type='${type}' AND item_id=old.id;
      DELETE FROM reference_relations WHERE target_type='${type}' AND target_id=old.id;
    END;`);
  }
}
