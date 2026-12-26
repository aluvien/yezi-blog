import type Database from "better-sqlite3";
import { installKnowledgeSearch } from "../knowledge/queries-index";
import { contentTables } from "./knowledge-schema";

const uuid = `lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||
  substr('89ab',1+(random() & 3),1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))`;
const clock = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

export function addKnowledgePlatform(db: Database.Database) {
  for (const table of Object.values(contentTables)) db.exec(`DROP TRIGGER IF EXISTS cleanup_topics_${table}`);
  db.exec(`
    CREATE TABLE notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL DEFAULT '', markdown TEXT NOT NULL DEFAULT '',
      doc TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', version INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL, published_title TEXT NOT NULL DEFAULT '',
      published_markdown TEXT NOT NULL DEFAULT '', published_at TEXT
    );
    CREATE TABLE note_revisions (
      note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE, version INTEGER NOT NULL,
      title TEXT NOT NULL, markdown TEXT NOT NULL, doc TEXT NOT NULL, tags TEXT NOT NULL, saved_at TEXT NOT NULL,
      PRIMARY KEY(note_id,version)
    ) WITHOUT ROWID;
    CREATE TABLE knowledge_media(uuid TEXT PRIMARY KEY, mime TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE note_public_media (
      note_id INTEGER NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
      media_uuid TEXT NOT NULL REFERENCES knowledge_media(uuid), PRIMARY KEY(note_id,media_uuid)
    ) WITHOUT ROWID;
    CREATE INDEX note_media_lookup ON note_public_media(media_uuid);
    CREATE TABLE knowledge_items (
      uuid TEXT PRIMARY KEY NOT NULL, type TEXT NOT NULL, item_id INTEGER NOT NULL, starred INTEGER NOT NULL DEFAULT 0,
      inbox INTEGER NOT NULL DEFAULT 1, archived INTEGER NOT NULL DEFAULT 0, in_life INTEGER NOT NULL DEFAULT 0,
      featured_order INTEGER NOT NULL DEFAULT 0 CHECK(featured_order BETWEEN 0 AND 3), version INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL, deleted_at TEXT, UNIQUE(type,item_id)
    );
    CREATE INDEX knowledge_recent ON knowledge_items(updated_at DESC) WHERE deleted_at IS NULL;
    CREATE INDEX knowledge_featured ON knowledge_items(featured_order) WHERE featured_order>0 AND deleted_at IS NULL;
    CREATE TABLE knowledge_links (
      from_uuid TEXT NOT NULL REFERENCES knowledge_items(uuid) ON UPDATE CASCADE ON DELETE CASCADE,
      to_uuid TEXT NOT NULL REFERENCES knowledge_items(uuid) ON UPDATE CASCADE ON DELETE CASCADE,
      PRIMARY KEY(from_uuid,to_uuid), CHECK (from_uuid<>to_uuid)
    ) WITHOUT ROWID;
    CREATE INDEX knowledge_reverse ON knowledge_links(to_uuid);
    ALTER TABLE topic_items RENAME TO legacy_members;
    CREATE TABLE topic_items (
      topic_id INTEGER NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK(type IN ('post','moment','reference','work','life_event','github_repository','note')),
      item_id INTEGER NOT NULL, PRIMARY KEY(topic_id,type,item_id)
    ) WITHOUT ROWID;
    INSERT INTO topic_items SELECT * FROM legacy_members;
    DROP TABLE legacy_members;
    CREATE INDEX idx_item_topics ON topic_items(type,item_id);
  `);
  // Keep the stable identity while an object is in the trash. Restoring its
  // original integer id reactivates the same UUID and its inbound links.
  for (const [type, table] of Object.entries(contentTables)) {
    const stamped = db.pragma(`table_info(${table})`) as { name: string }[];
    const time = ["updated_at", "created_at", "registered_at", "occurred_at"].find((key) =>
      stamped.some((c) => c.name === key),
    );
    const ref = type === "reference";
    db.exec(`
      INSERT INTO knowledge_items(uuid,type,item_id,updated_at,starred,inbox,archived)
      SELECT ${uuid},'${type}',id,${time ? `coalesce(${time},${clock})` : clock},
      ${ref ? "favorite,status='inbox',status='archived'" : "0,0,0"} FROM ${table};
      CREATE TRIGGER knowledge_${table}_add AFTER INSERT ON ${table} BEGIN
        INSERT INTO knowledge_items(uuid,type,item_id,updated_at,starred,inbox)
        VALUES(${uuid},'${type}',new.id,${clock},${ref ? "new.favorite" : 0},${ref || type === "note" ? 1 : 0})
        ON CONFLICT(type,item_id) DO UPDATE SET deleted_at=NULL,updated_at=${clock},version=version+1;
      END;
      CREATE TRIGGER knowledge_${table}_update AFTER UPDATE ON ${table} BEGIN
        UPDATE knowledge_items SET updated_at=${clock},version=version+1${ref ? ",starred=new.favorite" : ""}
        WHERE type='${type}' AND item_id=new.id;
      END;
      CREATE TRIGGER cleanup_topics_${table} AFTER DELETE ON ${table} BEGIN
        DELETE FROM topic_items WHERE type='${type}' AND item_id=old.id;
        DELETE FROM reference_relations WHERE target_type='${type}' AND target_id=old.id;
        UPDATE knowledge_items SET deleted_at=${clock},updated_at=${clock},featured_order=0,version=version+1
          WHERE type='${type}' AND item_id=old.id;
      END;
    `);
  }
  db.exec(`
    CREATE TRIGGER knowledge_favorite AFTER UPDATE OF starred ON knowledge_items
    WHEN new.type='reference' AND old.starred<>new.starred BEGIN
      UPDATE reference_library SET favorite=new.starred WHERE id=new.item_id AND favorite<>new.starred;
    END;
    CREATE TRIGGER knowledge_touch AFTER UPDATE OF starred,inbox,archived,in_life,featured_order ON knowledge_items
    WHEN new.version=old.version BEGIN
      UPDATE knowledge_items SET version=version+1,updated_at=${clock} WHERE uuid=new.uuid;
    END;
  `);
  installKnowledgeSearch(db);
}
