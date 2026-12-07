import crypto from "node:crypto";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

export function checkManifest(raw, publicKey, commit, phase) {
  const { message, signature } = JSON.parse(raw);
  if (!crypto.verify(null, Buffer.from(message), publicKey, Buffer.from(signature, "base64"))) throw new Error("发布凭证签名无效");
  const record = JSON.parse(message);
  if (record.commit !== commit || record.phase !== phase || !/^[a-f0-9]{64}$/.test(record.digest)) throw new Error("发布凭证与目标版本不符");
  return record.digest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [phase, digest, output] = process.argv.slice(2);
  if (!["built", "passed"].includes(phase) || !/^[a-f0-9]{64}$/.test(digest) || !/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA ?? "")) throw new Error("无效的发布参数");
  const message = JSON.stringify({ commit: process.env.GITHUB_SHA, phase, digest });
  const signature = crypto.sign(null, Buffer.from(message), process.env.RELEASE_SIGNING_KEY).toString("base64");
  fs.writeFileSync(output, JSON.stringify({ message, signature }));
}
