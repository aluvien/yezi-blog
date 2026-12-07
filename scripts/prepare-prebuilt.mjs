import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pathToFileURL } from "node:url";
import { runDeploymentCommand as run, preflightCandidate, readEnvironment } from "./deploy-in-place.mjs";
import { acquireProcessLock, isProcessLockBusy, releaseProcessLock } from "./process-lock.mjs";
import { deploymentCommandEnv } from "./pm2-command.mjs";
import { checkManifest } from "./release-manifest.mjs";
import { preparedDirectory } from "./prepared-directory.mjs";

async function download(url, file, maxBytes) {
  const code = await run("curl", ["--silent", "--show-error", "--location", "--proto", "=https", "--proto-redir", "=https",
    "--max-filesize", String(maxBytes), "--connect-timeout", "10", "--max-time", "240",
    "--output", file, "--write-out", "%{http_code}", url], path.dirname(file), process.env, 250_000);
  if (code === "404") return false;
  if (code !== "200") throw new Error(`GitHub 发布包请求失败 HTTP ${code}`);
  return true;
}

async function sha256(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export async function preparePrebuilt(project) {
  const envFile = process.env.BLOG_ENV_FILE || path.join(project, ".env.local");
  const env = deploymentCommandEnv({ ...process.env, ...readEnvironment(envFile), BLOG_ENV_FILE: envFile, GIT_TERMINAL_PROMPT: "0" });
  const cache = env.DEPLOY_PREBUILT_DIR;
  if (!cache) throw new Error("缺少 DEPLOY_PREBUILT_DIR");
  const data = path.join(env.BLOG_ROOT || project, "data");
  const remote = await run("git", ["ls-remote", "origin", "refs/heads/main"], project, env, 20_000);
  const commit = remote.split(/\s+/)[0];
  const prepared = preparedDirectory(cache, commit);
  if (fs.existsSync(path.join(prepared, "ready")) || fs.readFileSync(path.join(data, "deploy-commit"), "utf8").trim() === commit) return;
  const lockPath = path.join(data, ".deploy.lock");
  if (isProcessLockBusy(lockPath)) return;
  const lock = acquireProcessLock(lockPath);
  const scratch = path.join(cache, "working");
  try {
    fs.rmSync(scratch, { recursive: true, force: true });
    fs.mkdirSync(scratch, { mode: 0o700 });
    for (const item of fs.readdirSync(cache)) {
      if (/^[0-9a-f]{40}$/.test(item) && item !== commit) fs.rmSync(path.join(cache, item), { recursive: true, force: true });
    }
    const base = `https://github.com/aluvien/yezi-blog/releases/download/runtime-${commit}`;
    const key = fs.readFileSync(path.join(cache, "signer.pub"));
    const manifest = path.join(scratch, "manifest.json");
    if (!await download(base + "/built.json", manifest, 8192)) return;
    const digest = checkManifest(fs.readFileSync(manifest), key, commit, "built");
    const stamp = path.join(prepared, "digest");
    if (!fs.existsSync(stamp) || fs.readFileSync(stamp, "utf8") !== digest) {
      const payload = path.join(scratch, "runtime.cms");
      if (!await download(base + "/runtime.cms", payload, 1024 ** 3)) return;
      if (await sha256(payload) !== digest) throw new Error("发布包 SHA-256 校验失败");
      const archive = path.join(scratch, "runtime.tgz");
      await run("openssl", ["cms", "-decrypt", "-binary", "-inform", "DER", "-in", payload, "-inkey", path.join(cache, "recipient.key"), "-out", archive], scratch, env, 120_000);
      await run("git", ["fetch", "origin", "main"], project, env, 60_000);
      await run("git", ["merge-base", "--is-ancestor", commit, "FETCH_HEAD"], project, env);
      const source = path.join(scratch, "source");
      fs.mkdirSync(source, { mode: 0o700 });
      const sourceTar = path.join(scratch, "source.tar");
      await run("git", ["archive", "--output", sourceTar, commit], project, env);
      await run("tar", ["-xf", sourceTar, "-C", source], scratch, env, 60_000);
      await run("tar", ["-xzf", archive, "--no-same-owner", "-C", source], scratch, env, 120_000);
      const build = JSON.parse(fs.readFileSync(path.join(source, ".next", "release.json"), "utf8"));
      if (build.commit !== commit || build.nodeABI !== process.versions.modules || build.platform !== process.platform || build.arch !== process.arch
        || build.site !== env.NEXT_PUBLIC_SITE_URL || build.origins !== (env.SERVER_ACTION_ALLOWED_ORIGINS || "")) throw new Error("发布包与服务器运行环境不符");
      await preflightCandidate(project, source, { ...env, BLOG_ROOT: env.BLOG_ROOT || project, BLOG_DB_PATH: env.BLOG_DB_PATH || path.join(data, "blog.db"),
        BLOG_BUILD_READONLY: "true", DEPLOY_BUILD_COMMIT: commit }, { attempts: 30, interval: 500, token: "" });
      fs.rmSync(prepared, { recursive: true, force: true });
      fs.mkdirSync(prepared, { mode: 0o700 });
      fs.renameSync(source, path.join(prepared, "source"));
      fs.writeFileSync(stamp, digest);
      console.log(`已完成 ${commit.slice(0, 7)} 的只读预检`);
    }
    if (!await download(base + "/passed.json", manifest, 8192)) return;
    if (checkManifest(fs.readFileSync(manifest), key, commit, "passed") !== digest) throw new Error("测试凭证与预检发布包不符");
    fs.writeFileSync(path.join(prepared, "ready"), digest, { mode: 0o600 });
    console.log(`版本 ${commit.slice(0, 7)} 已就绪`);
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
    releaseProcessLock(lock);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  preparePrebuilt(path.resolve(process.env.DEPLOY_PROJECT_DIR || process.cwd())).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
