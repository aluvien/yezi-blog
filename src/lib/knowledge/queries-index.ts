import type Database from "better-sqlite3";

// External-content tables index the source text without storing another copy of it.
// Public queries never read these private indexes.
export function installKnowledgeSearch(db: Database.Database) {
  const sources = [
    { table: "notes", fields: ["title", "markdown", "tags"] },
    {
      table: "reference_library",
      fields: [
        "title",
        "source_name",
        "author",
        "category",
        "description",
        "summary",
        "url",
        "recommendation",
        "tags",
        "note",
      ],
    },
    { table: "reference_annotations", fields: ["quote", "note"] },
  ];
  for (const { table, fields } of sources) {
    const index = "knowledge_fts_" + table;
    const columns = fields.join(",");
    const values = (row: string) => fields.map((field) => row + "." + field).join(",");
    const insert = `INSERT INTO ${index}(rowid,${columns}) VALUES(new.id,${values("new")});`;
    const remove = `INSERT INTO ${index}(${index},rowid,${columns}) VALUES('delete',old.id,${values("old")});`;
    db.exec(`
      CREATE VIRTUAL TABLE ${index} USING fts5(${columns},content='${table}',content_rowid='id',tokenize='trigram');
      CREATE TRIGGER ${index}_insert AFTER INSERT ON ${table} BEGIN ${insert} END;
      CREATE TRIGGER ${index}_delete AFTER DELETE ON ${table} BEGIN ${remove} END;
      CREATE TRIGGER ${index}_update AFTER UPDATE OF ${columns} ON ${table} BEGIN ${remove} ${insert} END;
      INSERT INTO ${index}(${index}) VALUES('rebuild');
    `);
  }
}
