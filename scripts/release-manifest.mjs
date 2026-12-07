import crypto from "node:crypto";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

function verifiedRecord({ message, signature }, publicKey) {
  if (!crypto.verify(null, Buffer.from(message), publicKey, Buffer.from(signature, "base64"))) throw new Error("发布凭证签名无效");
  return JSON.parse(message);
}

export function readReleaseNotice(body, publicKey, now = Date.now()) {
  const record = verifiedRecord(body, publicKey);
  if (!["built", "passed"].includes(record.phase) || !Number.isSafeInteger(record.issuedAt)
    || Math.abs(now - record.issuedAt) > 15 * 60_000) throw new Error("无效或过期的发布通知");
  return record;
}

export function checkManifest(raw, publicKey, commit, phase) {
  const record = verifiedRecord(JSON.parse(raw), publicKey);
  if (record.commit !== commit || record.phase !== phase || !/^[a-f0-9]{64}$/.test(record.digest)) throw new Error("发布凭证与目标版本不符");
  return record.digest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [phase, digest, output] = process.argv.slice(2);
  if (!["built", "passed"].includes(phase) || !/^[a-f0-9]{64}$/.test(digest) || !/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA ?? "")) throw new Error("无效的发布参数");
  const message = JSON.stringify({ commit: process.env.GITHUB_SHA, phase, digest, issuedAt: Date.now() });
  const signature = crypto.sign(null, Buffer.from(message), process.env.RELEASE_SIGNING_KEY).toString("base64");
  fs.writeFileSync(output, JSON.stringify({ message, signature }));
}
