import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";
import { checkManifest, readReleaseNotice } from "../scripts/release-manifest.mjs";

test("a release signature binds the payload digest, full commit and CI stage", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const commit = "a".repeat(40), digest = "c".repeat(64);
  const message = JSON.stringify({ commit, digest, phase: "built" });
  const signature = crypto.sign(null, Buffer.from(message), privateKey).toString("base64");
  const raw = JSON.stringify({ message, signature });
  assert.equal(checkManifest(raw, publicKey, commit, "built"), digest);
  assert.throws(() => checkManifest(raw, publicKey, commit, "passed"));
  assert.throws(() => checkManifest(raw, publicKey, "b".repeat(40), "built"));
  assert.throws(() => checkManifest(raw.replace(digest, "d".repeat(64)), publicKey, commit, "built"));
});

test("only fresh signed CI notifications can wake preparation", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const now = Date.now();
  const message = JSON.stringify({ phase: "passed", issuedAt: now });
  const body = { message, signature: crypto.sign(null, Buffer.from(message), privateKey).toString("base64") };
  assert.equal(readReleaseNotice(body, publicKey, now).issuedAt, now);
  assert.throws(() => readReleaseNotice(body, publicKey, now + 16 * 60_000));
  assert.throws(() => readReleaseNotice({ ...body, message: message.replace("passed", "built") }, publicKey, now));
});
