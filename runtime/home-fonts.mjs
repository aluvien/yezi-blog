// Isolated process. HarfBuzz and the WOFF2 codec exit with this job.
import fs from "node:fs";
import path from "node:path";
import { subsetFont } from "./font-codec.mjs";

const [, , parent] = process.argv;
let input = "";
for await (const chunk of process.stdin) input += chunk;
const job = JSON.parse(input);
if (job.version !== 2 || !Array.isArray(job.faces) || !Array.isArray(job.protected)) {
  throw new Error("Invalid font job");
}
const facePattern = /^(lxgw-wenkai-lite|noto-serif-sc-(400|600))$/;
const keyPattern = /^[a-f0-9]{24}$/;
// Each page owns its retention window, even when both use the same source face.
if (job.profile !== undefined && !["home", "life"].includes(job.profile)) throw new Error("Invalid font profile");
const markerName = job.profile === "life" ? ".yezi-life-font-v1" : ".yezi-font-v4";
const root = path.resolve(parent);
fs.mkdirSync(root, { recursive: true, mode: 0o700 });

for (const { face, key, text } of job.faces) {
  if (!facePattern.test(face) || !keyPattern.test(key) || typeof text !== "string" || !text || [...text].length > 192) {
    throw new Error("Invalid font face");
  }
  const destination = path.join(root, key);
  const target = path.join(destination, face + ".woff2");
  if (fs.existsSync(target)) continue;
  const temp = fs.mkdtempSync(path.join(root, ".building-"));
  try {
    const source = fs.readFileSync(new URL("./" + face + ".ttf.br", import.meta.url));
    const data = subsetFont(source, text);
    if (data.toString("ascii", 0, 4) !== "wOF2") throw new Error("Invalid WOFF2 output");
    fs.writeFileSync(path.join(temp, face + ".woff2"), data);
    fs.writeFileSync(path.join(temp, markerName), face);
    try {
      // Readers see a complete directory. Another process may publish the same key.
      fs.renameSync(temp, destination);
    } catch (error) {
      if (!["EEXIST", "ENOTEMPTY"].includes(error.code)) throw error;
      if (fs.readFileSync(path.join(destination, markerName), "utf8") !== face) throw error;
      try {
        // Exclusive hard link prevents replacing a concurrently published file.
        fs.linkSync(path.join(temp, face + ".woff2"), target);
      } catch (linkError) {
        if (linkError.code !== "EEXIST") throw linkError;
      }
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

// Retain at least four versions per face and a 24-hour grace period for open
// pages. Only directories with our marker and exactly our files are eligible.
const protectedKeys = new Set(job.protected.filter(key => keyPattern.test(key)));
const previous = new Map();
for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (!entry.isDirectory() || !keyPattern.test(entry.name)) continue;
  const directory = path.join(root, entry.name);
  try {
    const face = fs.readFileSync(path.join(directory, markerName), "utf8");
    if (!facePattern.test(face)) continue;
    const names = fs.readdirSync(directory).sort();
    if (names.length !== 2 || names[0] !== markerName || names[1] !== face + ".woff2") continue;
    const list = previous.get(face) || [];
    list.push({ directory, key: entry.name, time: fs.statSync(directory).mtimeMs });
    previous.set(face, list);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}
for (const [face, versions] of previous) {
  versions.sort((a, b) => b.time - a.time || a.key.localeCompare(b.key));
  for (const version of versions.slice(4)) {
    if (protectedKeys.has(version.key) || version.time > Date.now() - 24 * 60 * 60 * 1000) continue;
    try {
      // An active request may have refreshed this directory after the scan.
      if (fs.statSync(version.directory).mtimeMs > Date.now() - 24 * 60 * 60 * 1000) continue;
      if (fs.readFileSync(path.join(version.directory, markerName), "utf8") !== face) continue;
      const names = fs.readdirSync(version.directory).sort();
      if (names.length !== 2 || names[0] !== markerName || names[1] !== face + ".woff2") continue;
      fs.unlinkSync(path.join(version.directory, face + ".woff2"));
      fs.unlinkSync(path.join(version.directory, markerName));
      // rmdir never removes a concurrently created unrelated file.
      fs.rmdirSync(version.directory);
    } catch (error) {
      if (!["ENOENT", "ENOTEMPTY"].includes(error.code)) throw error;
    }
  }
}
