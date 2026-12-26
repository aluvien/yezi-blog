import { expect, test } from "@playwright/test";
import Database from "better-sqlite3";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  "base64",
);

test("anonymous knowledge views only expose published snapshots and currently published media", async ({
  request,
  page,
}) => {
  const root = path.join(os.tmpdir(), "yezi-blog-playwright", "data");
  const db = new Database(path.join(root, "blog.db"), { fileMustExist: true });
  db.pragma("foreign_keys = ON");
  const run = crypto.randomBytes(6).toString("hex");
  const publicTitle = `VisibleNote${run}`;
  const publicBody = `VisibleBody${run}`;
  const draftNeedle = `PrivateDraftTitle${run}`;
  const draftTitle = draftNeedle + " private suffix";
  const draftBody = `PrivateDraftBody${run}`;
  const privateTitle = `PrivateNote${run}`;
  const publicId = crypto.randomUUID();
  const privateId = crypto.randomUUID();
  const topicSlug = `privacy-${run}`;
  const now = new Date().toISOString();
  const directory = path.join(root, "knowledge-media");
  let noteId = 0;
  let privateNoteId = 0;
  let topicId = 0;
  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    for (const uuid of [publicId, privateId]) {
      fs.writeFileSync(path.join(directory, uuid), png, { mode: 0o600, flag: "wx" });
      db.prepare("INSERT INTO knowledge_media(uuid,mime,size,created_at) VALUES(?,?,?,?)").run(
        uuid,
        "image/png",
        png.length,
        now,
      );
    }
    const image = `/api/knowledge/media/${publicId}`;
    const privateImage = `/api/knowledge/media/${privateId}`;
    const insert = db.prepare(
      "INSERT INTO notes(title,markdown,doc,tags,created_at,updated_at,published_title,published_markdown,published_at) VALUES(?,?,?,?,?,?,?,?,?)",
    );
    noteId = Number(
      insert.run(
        draftTitle,
        `${draftBody} ![private](${privateImage})`,
        "",
        "[]",
        now,
        now,
        publicTitle,
        `${publicBody} ![published](${image})`,
        now,
      ).lastInsertRowid,
    );
    privateNoteId = Number(insert.run(privateTitle, draftBody, "", "[]", now, now, "", "", null).lastInsertRowid);
    db.prepare("INSERT INTO note_public_media(note_id,media_uuid) VALUES(?,?)").run(noteId, publicId);
    topicId = Number(
      db
        .prepare("INSERT INTO topics(name,slug,visibility,sort_order) VALUES(?,?,?,?)")
        .run(`Privacy${run}`, topicSlug, "public", 0).lastInsertRowid,
    );
    const membership = db.prepare("INSERT INTO topic_items(topic_id,type,item_id) VALUES(?,'note',?)");
    membership.run(topicId, noteId);
    membership.run(topicId, privateNoteId);
    db.prepare("UPDATE knowledge_items SET in_life=1 WHERE type='note' AND item_id IN (?,?)").run(noteId, privateNoteId);
    const getUuid = db.prepare("SELECT uuid FROM knowledge_items WHERE type='note' AND item_id=?");
    const noteUuid = (getUuid.get(noteId) as { uuid: string }).uuid;
    const privateNoteUuid = (getUuid.get(privateNoteId) as { uuid: string }).uuid;

    const privateView = await request.get("/life?view=mine", { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(privateView.status());
    expect(privateView.headers().location).toContain("/admin/login");
    const workspace = await request.get(`/admin/knowledge?item=${privateNoteUuid}`, { maxRedirects: 0 });
    expect([302, 303, 307, 308]).toContain(workspace.status());
    expect(workspace.headers().location).toContain("/admin/login");
    const login = new URL(workspace.headers().location, workspace.url());
    expect(login.searchParams.get("next")).toBe("knowledge");
    expect(login.searchParams.get("item")).toBe(privateNoteUuid);
    expect(await workspace.text()).not.toContain(privateTitle);
    expect((await request.get("/api/admin/knowledge/transfer", { maxRedirects: 0 })).status()).toBe(401);

    const privateUrl = `/life/notes/${privateNoteUuid}`;
    const privateNote = await request.get(privateUrl, { maxRedirects: 0 });
    expect(privateNote.status()).toBe(404);
    expect(await privateNote.text()).not.toContain(privateTitle);

    const published = await request.get(`/life/notes/${noteUuid}`);
    expect(published.status()).toBe(200);
    const publicHtml = await published.text();
    expect(publicHtml).toContain(publicTitle);
    expect(publicHtml).toContain(publicBody);
    expect(publicHtml).not.toContain(draftTitle);
    expect(publicHtml).not.toContain(draftBody);
    expect(publicHtml).not.toContain(privateImage);

    for (const query of [`?topic=${topicSlug}`, `?q=${publicTitle}`, `?q=${draftNeedle}`]) {
      const response = await request.get(`/life${query}`);
      expect(response.status()).toBe(200);
      const body = await response.text();
      expect(body).not.toContain(draftTitle);
      expect(body).not.toContain(draftBody);
      expect(body).not.toContain(privateTitle);
      expect(body).not.toContain(privateImage);
      if (!query.includes(draftNeedle)) expect(body).toContain(publicTitle);
      else expect(body).not.toContain(publicTitle);
    }
    await page.goto(`/life?topic=${topicSlug}`);
    await expect(page.getByRole("main")).toContainText(publicTitle);
    await expect(page.getByRole("main")).not.toContainText(privateTitle);

    const exposed = await request.get(image);
    expect(exposed.status()).toBe(200);
    expect(exposed.headers()["content-type"]).toBe("image/png");
    expect(exposed.headers()["cache-control"]).toContain("no-store");
    expect((await request.get(privateImage)).status()).toBe(404);
    db.prepare("UPDATE notes SET published_at=NULL WHERE id=?").run(noteId);
    expect((await request.get(image)).status()).toBe(404);
    expect((await request.get(`/life/notes/${noteUuid}`)).status()).toBe(404);
  } finally {
    if (topicId) db.prepare("DELETE FROM topics WHERE id=?").run(topicId);
    if (noteId) db.prepare("DELETE FROM notes WHERE id=?").run(noteId);
    if (privateNoteId) db.prepare("DELETE FROM notes WHERE id=?").run(privateNoteId);
    for (const uuid of [publicId, privateId]) {
      db.prepare("DELETE FROM knowledge_media WHERE uuid=?").run(uuid);
      fs.rmSync(path.join(directory, uuid), { force: true });
    }
    db.close();
  }
});
