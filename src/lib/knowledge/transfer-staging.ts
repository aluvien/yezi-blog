import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { Readable, Transform } from "node:stream";
import type { ReadableStream as NodeStream } from "node:stream/web";
import { MAX_CHUNK, MAX_FILES, MAX_UPLOAD, sha256, validPath, validUuid } from "./transfer-format";
import type { Upload } from "./transfer-input";

type Part = { name: string; size: number };
type Session = { files: Part[]; epoch: string; expires: number; checked?: string };
const root = path.join(os.tmpdir(), "yezi-knowledge-" + sha256(process.cwd()).slice(0, 12));
const lifetime = 30 * 60_000;
const metadata = (dir: string) => path.join(dir, "session.json");

function prepareRoot() {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || (stat.mode & 0o077) !== 0 || stat.uid !== process.getuid?.())
    throw new Error("临时存储权限无效。");
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-z]+-[a-f0-9]{64}$/.test(entry.name)) continue;
    const folder = path.join(root, entry.name);
    if (Date.now() - fs.statSync(folder).mtimeMs > lifetime * 2) fs.rmSync(folder, { recursive: true, force: true });
  }
}

export function startStage(session: string, files: unknown, epoch: string) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_FILES) throw new Error("文件数量无效。");
  let size = 0;
  const names = new Set<string>();
  const parts = files.map((file) => {
    if (!validPath(file?.name) || !Number.isSafeInteger(file.size) || file.size < 1 || names.has(file.name)) {
      throw new Error("文件路径重复、无效或内容为空。");
    }
    names.add(file.name);
    size += file.size;
    return { name: file.name, size: file.size };
  });
  if (size > MAX_UPLOAD) throw new Error("单次导入不能超过 512 MB。");
  prepareRoot();
  const id = randomUUID();
  const directory = stagePath(session, id);
  fs.mkdirSync(directory, { mode: 0o700 });
  const data: Session = { files: parts, epoch, expires: Date.now() + lifetime };
  fs.writeFileSync(metadata(directory), JSON.stringify(data), { mode: 0o600, flag: "wx" });
  return id;
}

function stagePath(session: string, id: string) {
  if (!validUuid(id)) throw new Error("导入任务无效。");
  return path.join(root, "input-" + sha256(session + ":" + id));
}

export function exportStage() {
  prepareRoot();
  const dir = path.join(root, "output-" + sha256(randomUUID()));
  fs.mkdirSync(dir, { mode: 0o700 });
  return dir;
}

export async function withStage<T>(session: string, id: string, run: (dir: string, data: Session) => Promise<T>) {
  const directory = stagePath(session, id);
  if (!fs.existsSync(metadata(directory))) throw new Error("导入任务已过期，请重新选择文件。");
  const lock = path.join(directory, ".active");
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch {
    throw new Error("导入正在处理中，请稍后重试。");
  }
  try {
    const data = JSON.parse(fs.readFileSync(metadata(directory), "utf8")) as Session;
    if (Date.now() > data.expires) throw new Error("导入任务已过期，请重新选择文件。");
    return await run(directory, data);
  } finally {
    if (fs.existsSync(lock)) fs.rmdirSync(lock);
  }
}

export function markChecked(directory: string, data: Session, hash: string) {
  fs.writeFileSync(metadata(directory), JSON.stringify({ ...data, checked: hash }), { mode: 0o600 });
}

export function filesFor(directory: string, data: Session): Upload[] {
  return data.files.map(({ name, size }, index) => {
    const file = path.join(directory, String(index));
    if (!fs.existsSync(file) || fs.statSync(file).size !== size) throw new Error("上传未完成，请重新选择文件。");
    return { name, file };
  });
}

export async function appendPart(directory: string, data: Session, index: number, offset: number, request: Request) {
  const part = data.files[index];
  if (
    !part ||
    data.checked ||
    !request.body ||
    !Number.isSafeInteger(index) ||
    !Number.isSafeInteger(offset) ||
    offset < 0
  ) {
    throw new Error("上传参数无效。");
  }
  const file = path.join(directory, String(index));
  const current = fs.existsSync(file) ? fs.statSync(file).size : 0;
  const limit = Math.min(MAX_CHUNK, part.size - offset);
  if (current !== offset || limit <= 0) throw new Error("上传位置有误，请重新选择文件。");
  let size = 0;
  try {
    const body = Readable.fromWeb(request.body as NodeStream<Uint8Array>);
    await pipeline(
      body,
      new Transform({
        transform(chunk, _encoding, done) {
          size += chunk.length;
          if (size > limit) return done(new Error("上传片段超出限制。"));
          done(null, chunk);
        },
      }),
      fs.createWriteStream(file, { flags: "a", mode: 0o600 }),
    );
    if (!size) throw new Error("上传片段为空。");
    return current + size;
  } catch (error) {
    if (fs.existsSync(file)) fs.truncateSync(file, current);
    throw error;
  }
}
