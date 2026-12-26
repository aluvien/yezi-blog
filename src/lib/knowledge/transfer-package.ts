import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createGunzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { Transform } from "node:stream";
import * as tar from "tar";
import {
  FORMAT,
  MAX_FILES,
  MAX_ITEMS,
  MAX_MANIFEST,
  MAX_UPLOAD,
  MB,
  VERSION,
  validPath,
  validUuid,
  type RecordData,
} from "./transfer-format";

export type TransferEntry = {
  type: string;
  uuid: string;
  state: RecordData;
  data: RecordData;
  history?: RecordData[];
  reading?: RecordData;
  annotations?: RecordData[];
  archive?: RecordData;
  media?: string[];
};

export type TransferFile = {
  name: string;
  sha256: string;
  size: number;
  mime?: string;
  data?: string;
};

export type Bundle = {
  format: typeof FORMAT;
  version: typeof VERSION;
  items: TransferEntry[];
  topics: RecordData[];
  members: { topic: string; uuid: string }[];
  links: { from: string; to: string; context?: string }[];
  files: TransferFile[];
};

export function emptyBundle(): Bundle {
  return { format: FORMAT, version: VERSION, items: [], topics: [], members: [], links: [], files: [] };
}

export function fileDigest(file: string) {
  const hash = createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const buf = Buffer.allocUnsafe(256 * 1024);
    let size = 0;
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (!n) break;
      size += n;
      hash.update(buf.subarray(0, n));
    }
    return { sha256: hash.digest("hex"), size };
  } finally {
    fs.closeSync(fd);
  }
}

const digestPattern = /^[a-f0-9]{64}$/;
const archivePath = /^(?:manifest\.json|files\/[a-f0-9]{64})$/;

// Check the decompressed byte count as well as the sum of declared tar sizes.
async function unpack(input: string, destination: string) {
  const archive = path.join(destination, "bundle.tar");
  let total = 0;
  await pipeline(
    fs.createReadStream(input),
    createGunzip(),
    new Transform({
      transform(chunk, _encoding, done) {
        total += chunk.length;
        if (total > MAX_UPLOAD + MAX_MANIFEST + 16 * MB) return done(new Error("解包后的文件超过上限。"));
        done(null, chunk);
      },
    }),
    fs.createWriteStream(archive, { flags: "wx", mode: 0o600 }),
  );
  const names = new Set<string>();
  let size = 0;
  await tar.t({
    file: archive,
    strict: true,
    onReadEntry(entry) {
      size += entry.size;
      if (
        entry.type !== "File" ||
        !archivePath.test(entry.path) ||
        names.has(entry.path) ||
        names.size >= MAX_FILES + 1 ||
        size > MAX_UPLOAD + MAX_MANIFEST ||
        entry.size > (entry.path === "manifest.json" ? MAX_MANIFEST : 20 * MB)
      ) {
        throw new Error("知识包含有非法路径、重复文件或超限数据。");
      }
      names.add(entry.path);
    },
  });
  if (!names.has("manifest.json")) throw new Error("知识包缺少清单。");
  await tar.x({
    file: archive,
    cwd: destination,
    strict: true,
    preserveOwner: false,
    preservePaths: false,
    filter: (name, entry) => names.has(name) && entry.type === "File",
  });
  fs.unlinkSync(archive);
  return names;
}

export async function openPackage(input: string, destination: string, compressed: boolean) {
  fs.mkdirSync(destination, { mode: 0o700 });
  const paths = compressed ? await unpack(input, destination) : new Set<string>();
  const manifest = compressed ? path.join(destination, "manifest.json") : input;
  if (fs.statSync(manifest).size > MAX_MANIFEST) throw new Error("清单超过 32 MB，请改用分批导出。");
  const bundle = JSON.parse(fs.readFileSync(manifest, "utf8")) as Bundle;
  if (
    bundle?.format !== FORMAT ||
    bundle.version !== VERSION ||
    ![bundle.items, bundle.members, bundle.links, bundle.topics, bundle.files].every(Array.isArray) ||
    bundle.items.length > MAX_ITEMS ||
    bundle.topics.length > MAX_ITEMS ||
    bundle.links.length + bundle.members.length > MAX_ITEMS * 4 ||
    bundle.files.length > MAX_FILES
  ) {
    throw new Error("知识包版本、结构或数量不受支持。");
  }
  const ids = new Set<string>();
  for (const item of bundle.items) {
    if (!validUuid(item?.uuid) || ids.has(item.uuid) || !item.data || !item.state || typeof item.type !== "string") {
      throw new Error("知识条目缺少标识或存在重复。");
    }
    ids.add(item.uuid);
  }
  const names = new Set<string>();
  const used = new Set<string>();
  for (const file of bundle.files) {
    if (
      !validPath(file?.name) ||
      typeof file.sha256 !== "string" ||
      !digestPattern.test(file.sha256) ||
      names.has(file.name) ||
      !Number.isSafeInteger(file.size) ||
      file.size < 0 ||
      file.size > 20 * MB
    )
      throw new Error("附件清单无效。");
    names.add(file.name);
    const relative = "files/" + file.sha256;
    const target = path.join(destination, relative);
    if (!compressed) {
      if (typeof file.data !== "string" || file.data.length > 28 * MB) throw new Error("JSON 附件数据不完整。");
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      if (!used.has(relative)) fs.writeFileSync(target, Buffer.from(file.data, "base64"), { flag: "wx", mode: 0o600 });
      delete file.data;
    } else if (!paths.has(relative)) throw new Error("知识包缺少附件。");
    if (!used.has(relative)) {
      const actual = fileDigest(target);
      if (actual.size !== file.size || actual.sha256 !== file.sha256) throw new Error("附件校验失败。");
    }
    if (fs.statSync(target).size !== file.size) throw new Error("附件大小与清单不符。");
    used.add(relative);
  }
  if (compressed && paths.size !== used.size + 1) throw new Error("知识包包含未登记文件。");
  return bundle;
}

/** Keep the export on disk and stream it to the HTTP client. Binary assets are deduplicated by digest. */
export function stageFile(directory: string, bundle: Bundle, name: string, source: string, mime?: string) {
  if (bundle.files.some((item) => item.name === name)) return;
  if (!validPath(name) || bundle.files.length >= MAX_FILES || !fs.lstatSync(source).isFile()) {
    throw new Error("附件路径无效或超出数量上限。");
  }
  const folder = path.join(directory, "files");
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  const info = fileDigest(source);
  if (info.size > 20 * MB) throw new Error("单个附件超过 20 MB。");
  const target = path.join(folder, info.sha256);
  if (!fs.existsSync(target)) fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
  bundle.files.push({ name, ...info, mime });
}

export async function writePackage(directory: string, bundle: Bundle, compressed: boolean) {
  // Every download must fit the same limits when it is read back.
  const sizes = new Map(bundle.files.map((file) => [file.sha256, file.size]));
  if (
    bundle.items.length > MAX_ITEMS ||
    bundle.topics.length > MAX_ITEMS ||
    bundle.members.length + bundle.links.length > MAX_ITEMS * 4 ||
    bundle.files.length > MAX_FILES ||
    [...sizes.values()].reduce((sum, size) => sum + size, 0) > MAX_UPLOAD
  ) {
    throw new Error("资料数量或附件总大小超过知识包导入上限，请使用整站备份。");
  }
  const manifest = path.join(directory, "manifest.json");
  const fd = fs.openSync(manifest, "wx", 0o600);
  let bytes = 0;
  const write = (value: string) => {
    bytes += Buffer.byteLength(value);
    if (bytes > MAX_MANIFEST) throw new Error(compressed ? "清单超过 32 MB。" : "JSON 超过 32 MB，请选择完整知识包。");
    fs.writeFileSync(fd, value);
  };
  try {
    write(JSON.stringify({ format: FORMAT, version: VERSION }).slice(0, -1));
    for (const key of ["items", "topics", "members", "links", "files"] as const) {
      write("," + JSON.stringify(key) + ":[");
      let first = true;
      for (const row of bundle[key]) {
        if (!first) write(",");
        first = false;
        if (key === "files" && !compressed) {
          const file = row as TransferFile;
          write(JSON.stringify({ ...file, data: fs.readFileSync(path.join(directory, "files", file.sha256), "base64") }));
        } else write(JSON.stringify(row));
      }
      write("]");
    }
    write("}");
  } finally {
    fs.closeSync(fd);
  }
  if (!compressed) return manifest;
  const output = path.join(directory, "knowledge.tar.gz");
  const names = [...sizes.keys()].map((digest) => "files/" + digest);
  await tar.c({ file: output, cwd: directory, gzip: true, portable: true, noDirRecurse: true, mode: 0o600 }, [
    "manifest.json",
    ...names,
  ]);
  if (fs.statSync(output).size > MAX_UPLOAD) throw new Error("完整知识包超过 512 MB。");
  return output;
}
