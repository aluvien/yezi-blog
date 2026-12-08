import { isProcessLockBusy } from "../../../scripts/process-lock.mjs";
import { preparedDirectory } from "../../../scripts/prepared-directory.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import { deploymentCommandEnv, resolvePm2Command } from "../../../scripts/pm2-command.mjs";
import { readDeployedBuildCommit } from "@/lib/deploy-build";
import type {
  GithubDeployStatus,
  GithubVersionStatus,
  ScheduleGithubRestartActionResult,
  SyncGithubActionResult,
} from "@/lib/actions/sync";

/**
 * GitHub 同步与项目目录更新的业务核心。鉴权由调用方负责。
 */

type CommandResult = { stdout: string; stderr: string };

type GithubVersionCache = {
  expiresAt: number;
  result: GithubVersionStatus;
};

const GITHUB_VERSION_CACHE_MS = 30_000;
let githubVersionCache: GithubVersionCache | null = null;

function runCommand(command: string, args: string[], cwd: string, timeout: number, env?: NodeJS.ProcessEnv): Promise<CommandResult> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { cwd, env, timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        const rawDetail = String(stderr || stdout || error.message).trim();
        const detail = rawDetail.length > 1_400 ? `${rawDetail.slice(0, 700)}\n…\n${rawDetail.slice(-700)}` : rawDetail;
        const wrapped = new Error(detail);
        if (typeof (error as NodeJS.ErrnoException).code === "string") {
          (wrapped as NodeJS.ErrnoException).code = (error as NodeJS.ErrnoException).code;
        }
        reject(wrapped);
        return;
      }
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

type Pm2Process = { name?: string; pm2_env?: { pm_cwd?: string } };

type DeploymentSupervisor =
  | { mode: "pm2"; processName: string; pm2Bin: string }
  | { mode: "direct" }
  | { mode: "unavailable"; error: string };

function deploymentEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };

  // 当前 Server Action 运行在 Next standalone 进程中。standalone 会把已经
  // JSON 序列化的配置写进 __NEXT_PRIVATE_STANDALONE_CONFIG；若子进程继承它，
  // `next build` 会跳过 next.config.ts，并因函数配置已丢失而构建失败。
  // 所有 __NEXT_PRIVATE_* 都是当前 Next 进程的内部状态，不应带入新的构建进程。
  // PM2/宝塔有时会为开发环境预设 TURBOPACK=1；本项目的生产构建明确使用
  // `next build --webpack`，两者同时存在会被 Next 16 直接判定为冲突。
  for (const key of Object.keys(env)) {
    if (
      key.startsWith("__NEXT_PRIVATE_")
      || key === "TURBOPACK"
      || key.startsWith("TURBOPACK_")
      || key.startsWith("NEXT_TURBOPACK")
    ) {
      delete env[key];
    }
  }

  // GitHub 同步固定直连，避免宝塔、终端或旧环境变量把 Git 请求转发到
  // 不可用的代理，导致同步和版本检查出现“有时成功、有时失败”。
  for (const key of [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "http_proxy",
    "https_proxy",
    "all_proxy",
    "npm_config_proxy",
    "npm_config_https_proxy",
  ]) {
    delete env[key];
  }

  return deploymentCommandEnv({
    ...env,
    // 同步按钮不能等待 Git 询问账号密码，否则 Server Action 会一直挂起。
    GIT_TERMINAL_PROMPT: "0",
    PM2_HOME: process.env.PM2_HOME?.trim() || path.join(os.homedir(), ".pm2"),
  });
}

function deploymentProjectDir(): string {
  return path.resolve(
    process.env.DEPLOY_PROJECT_DIR?.trim()
      || (process.env.NODE_ENV === "production" ? "/www/wwwroot/yezi.me" : process.cwd()),
  );
}

function shortCommit(commit: string): string {
  return commit.slice(0, 7);
}

function cacheGithubVersionStatus(result: GithubVersionStatus): GithubVersionStatus {
  githubVersionCache = { expiresAt: Date.now() + GITHUB_VERSION_CACHE_MS, result };
  return result;
}

function invalidateGithubVersionCache(): void {
  githubVersionCache = null;
}

/** PM2 may prefix `jlist` with an update notice; extract the JSON payload safely. */
function parsePm2ProcessList(output: string): Pm2Process[] {
  const start = output.indexOf("[");
  const end = output.lastIndexOf("]");
  if (start < 0 || end < start) throw new Error("PM2 jlist 没有返回进程 JSON");
  try {
    const processes = JSON.parse(output.slice(start, end + 1));
    if (!Array.isArray(processes)) throw new Error("not an array");
    return processes as Pm2Process[];
  } catch {
    throw new Error("PM2 jlist 返回格式无效");
  }
}

function isPm2CommandMissing(error: unknown): boolean {
  return (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
}

function managedProjectDirectories(projectDir: string): Set<string> {
  return new Set([projectDir, path.join(projectDir, ".next", "standalone")].map((directory) => {
    try { return fs.realpathSync(directory); } catch { return path.resolve(directory); }
  }));
}

/**
 * Resolve the process supervisor conservatively. A PM2 query that is broken or
 * ambiguous must never make us kill the HTTP port as though it were unmanaged.
 */
async function resolveDeploymentSupervisor(projectDir: string): Promise<DeploymentSupervisor> {
  const configuredName = process.env.DEPLOY_PM2_NAME?.trim();
  const explicitlyDirect = process.env.DEPLOY_RESTART_MODE === "direct";
  if (explicitlyDirect && !configuredName) return { mode: "direct" };
  try {
    const pm2 = resolvePm2Command({ env: deploymentEnv(), cwd: projectDir });
    const result = await runCommand(pm2.command, [...pm2.args, "jlist"], projectDir, 15_000, pm2.env);
    const processes = parsePm2ProcessList(result.stdout);
    if (configuredName) {
      if (processes.some((item) => item.name === configuredName)) return { mode: "pm2", processName: configuredName, pm2Bin: pm2.bin };
      return { mode: "unavailable", error: `PM2 中未找到配置的进程 ${configuredName}，已取消部署以避免误停 3030 端口` };
    }
    const expectedDirectories = managedProjectDirectories(projectDir);
    const match = processes.find((item) => item.name && item.pm2_env?.pm_cwd && expectedDirectories.has(path.resolve(item.pm2_env.pm_cwd)));
    if (match?.name) return { mode: "pm2", processName: match.name, pm2Bin: pm2.bin };
    if (explicitlyDirect) return { mode: "direct" };
    return { mode: "unavailable", error: "未识别到当前项目的 PM2 进程；如确为非 PM2 直启部署，请显式设置 DEPLOY_RESTART_MODE=direct" };
  } catch (error) {
    // A machine without PM2 is the only implicit direct-deployment case. Any
    // other failure could mean the PM2 daemon is still supervising 3030.
    if (!configuredName && !process.env.DEPLOY_PM2_BIN?.trim() && process.env.pm_id === undefined && isPm2CommandMissing(error)) return { mode: "direct" };
    const detail = error instanceof Error ? error.message : "未知错误";
    return { mode: "unavailable", error: `无法确认 PM2 进程状态（${detail}）；已取消部署以避免误停 3030 端口` };
  }
}

/** 后台和终端共用项目目录更新脚本。 */
export async function syncLatestGithub(): Promise<SyncGithubActionResult> {
  invalidateGithubVersionCache();
  try {
    const projectDir = deploymentProjectDir();
    if (!fs.existsSync(path.join(projectDir, "package.json"))) return { ok: false, error: `部署目录无效：${projectDir}` };
    const supervisor = await resolveDeploymentSupervisor(projectDir);
    if (supervisor.mode === "unavailable") return { ok: false, error: supervisor.error };
    if (supervisor.mode !== "pm2") return { ok: false, error: "项目目录更新需要现有 PM2 进程；请配置 DEPLOY_PM2_NAME" };
    const envFile = path.resolve(process.env.BLOG_ENV_FILE?.trim() || path.join(projectDir, ".env.local"));
    if (!fs.existsSync(envFile)) return { ok: false, error: `缺少稳定外部环境文件：${envFile}` };
    if ((fs.statSync(envFile).mode & 0o077) !== 0) return { ok: false, error: "外部环境文件权限必须为 0600" };
    const statusFile = path.join(process.env.BLOG_ROOT?.trim() || projectDir, "data", "deploy-status.json");
    if (isProcessLockBusy(path.join(path.dirname(statusFile), ".deploy.lock"))) return { ok: false, error: "已有一次部署正在执行，请等待完成" };
    const version = await getGithubVersionStatus({ bypassCache: true });
    if (version.status === "up-to-date") return { ok: true, changed: false, message: "代码已是最新，无需更新，网站继续正常运行。" };
    if (version.preparing) return { ok: false, error: "新版本正在准备，测试和本机预检通过后即可更新" };
    if (version.status !== "outdated") return { ok: false, error: version.error || "无法确认有新版本，已取消更新" };
    const runner = path.join(projectDir, "scripts", "deploy-in-place.mjs");
    const launcher = path.join(projectDir, "scripts", "launch-detached-deploy.mjs");
    if (!fs.existsSync(runner)) return { ok: false, error: "缺少项目目录更新脚本 deploy-in-place.mjs" };
    if (!fs.existsSync(launcher)) return { ok: false, error: "缺少独立部署启动器" };
    const taskId = crypto.randomUUID();
    const startedAt = new Date().toISOString();
    fs.mkdirSync(path.dirname(statusFile), { recursive: true, mode: 0o700 });
    fs.writeFileSync(statusFile, `${JSON.stringify({ status: "queued", taskId, startedAt, updatedAt: startedAt, message: "正在准备更新，旧站保持在线" })}\n`, { mode: 0o600 });
    const logFile = path.join(path.dirname(statusFile), "deploy.log");
    const launchEnv = deploymentCommandEnv({
      ...deploymentEnv(),
      DEPLOY_PROJECT_DIR: projectDir,
      DEPLOY_PM2_NAME: supervisor.processName,
      DEPLOY_PM2_BIN: supervisor.pm2Bin,
      DEPLOY_RESTART_MODE: "pm2",
      DEPLOY_STATUS_FILE: statusFile,
      DEPLOY_TASK_ID: taskId,
      DEPLOY_STARTED_AT: startedAt,
      DEPLOY_LOG_FILE: logFile,
      DEPLOY_REQUIRE_ORPHAN: "1",
      BLOG_ENV_FILE: envFile,
    });

    // A merely `detached` child still has this Next process as its parent.
    // PM2 recursively kills that child tree when switching the managed app,
    // which used to terminate the deployer immediately after `pm2 delete`.
    // The short-lived launcher exits first, so the real worker is reparented
    // outside the web process tree before it may touch PM2.
    try {
      await runCommand(process.execPath, [launcher, runner], projectDir, 10_000, launchEnv);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      fs.writeFileSync(statusFile, `${JSON.stringify({ status: "failed", taskId, startedAt, updatedAt: new Date().toISOString(), error: `无法启动独立部署任务：${detail}` })}\n`, { mode: 0o600 });
      throw error;
    }
    return {
      ok: true,
      changed: true,
      taskId,
      message: process.env.DEPLOY_PREBUILT_DIR ? "正在备份并切换到已预检的版本。" : "已启动更新；准备和预检期间旧站保持在线，切换版本时短暂重启。",
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : "同步或部署异常";
    return { ok: false, error: `同步失败：${message}` };
  }
}

/**
 * 在同步/构建的成功响应已送达浏览器后才安排 PM2 重启。
 *
 * 这必须和 syncLatestGithub 分开：PM2 重启当前 standalone 进程会中断
 * 正在传输的 Server Action Flight 响应，导致前端第一次点击显示通用网络错误。
 */
export async function scheduleGithubRestart(): Promise<ScheduleGithubRestartActionResult> {
  return { ok: false, error: "更新任务会统一负责重启，不再接受独立重启请求" };
}

/** 查询项目更新任务写入的状态，供设置页确认健康检查结果。 */
export async function getGithubDeployStatus(): Promise<GithubDeployStatus> {
  const projectDir = deploymentProjectDir();
  // 必须与 syncLatestGithub 使用同一根目录，否则 BLOG_ROOT 与部署目录不同时，
  // 后台会持续读到旧状态，App 也无法获知更新任务的真实进度。
  const statusFile = path.join(process.env.BLOG_ROOT?.trim() || projectDir, "data", "deploy-status.json");
  try {
    const value = JSON.parse(fs.readFileSync(statusFile, "utf8")) as Partial<GithubDeployStatus>;
    if (["queued", "building", "switching", "checking", "rolling_back"].includes(value.status ?? "")
      && Date.now() - Date.parse(value.updatedAt || value.startedAt || "") > 60_000
      && !isProcessLockBusy(path.join(path.dirname(statusFile), ".deploy.lock"))) {
      return { ...value, status: "failed", error: "上次更新进程已中断，请重新更新；若网站未正常运行，请先检查进程和保留的部署备份。" };
    }
    if (["queued", "building", "switching", "checking", "rolling_back", "success", "failed"].includes(value.status ?? "")) {
      return {
        status: value.status as GithubDeployStatus["status"], updatedAt: value.updatedAt,
        startedAt: value.startedAt, taskId: value.taskId, stage: value.stage,
        message: value.message, step: value.step, totalSteps: value.totalSteps, error: value.error,
      };
    }
  } catch {
    // 状态文件还未生成或正在被重启脚本替换。
  }
  return { status: "unknown" };
}

/**
 * 检查服务器当前已部署构建是否与 GitHub origin/main 一致。
 * 只执行只读 Git 命令，不会拉取代码、构建项目或修改数据库。
 */
export async function getGithubVersionStatus(options?: { bypassCache?: boolean }): Promise<GithubVersionStatus> {
  if (!options?.bypassCache && githubVersionCache && githubVersionCache.expiresAt > Date.now()) {
    return githubVersionCache.result;
  }

  const projectDir = deploymentProjectDir();
  const env = deploymentEnv();

  try {
    const root = await runCommand("git", ["rev-parse", "--show-toplevel"], projectDir, 5_000, env);
    if (path.resolve(root.stdout.trim()) !== projectDir) {
      return cacheGithubVersionStatus({
        status: "unavailable",
        error: "部署目录不是 Git 仓库根目录",
      });
    }

    const branch = await runCommand("git", ["branch", "--show-current"], projectDir, 5_000, env);
    if (branch.stdout.trim() !== "main") {
      return cacheGithubVersionStatus({
        status: "unavailable",
        error: `服务器当前分支不是 main${branch.stdout.trim() ? `（${branch.stdout.trim()}）` : ""}`,
      });
    }

    const local = await runCommand("git", ["rev-parse", "HEAD"], projectDir, 5_000, env);
    const sourceCommit = local.stdout.trim().split(/\s+/)[0] || "";
    if (!/^[0-9a-f]{40}$/i.test(sourceCommit)) throw new Error("无法读取服务器源码提交");

    // 拉取后的源码不代表运行中的构建。构建失败并恢复旧产物时，main
    // 已推进但网站仍是旧版本，必须优先比较健康检查后保存的部署记录。
    // 首次部署或开发环境没有记录时，才回退到源码 HEAD。
    const localCommit = readDeployedBuildCommit(process.env.BLOG_ROOT?.trim() || projectDir) || sourceCommit;

    const changes = await runCommand("git", ["status", "--porcelain=v1", "--untracked-files=no"], projectDir, 5_000, env);
    if (changes.stdout.trim()) {
      return cacheGithubVersionStatus({
        status: "dirty",
        localCommit: shortCommit(localCommit),
        error: "服务器存在未提交的源码改动，同步前需要先处理这些改动",
      });
    }

    const remote = await runCommand("git", ["ls-remote", "origin", "refs/heads/main"], projectDir, 8_000, env);
    const remoteCommit = remote.stdout.trim().split(/\s+/)[0] || "";
    if (!/^[0-9a-f]{40}$/i.test(remoteCommit)) throw new Error("GitHub 没有返回 origin/main 的有效提交");

    let preparing: boolean | undefined;
    if (localCommit !== remoteCommit && process.env.DEPLOY_PREBUILT_DIR) {
      preparing = !fs.existsSync(path.join(preparedDirectory(process.env.DEPLOY_PREBUILT_DIR, remoteCommit), "ready"));
    } else if (localCommit !== remoteCommit && process.env.DEPLOY_NATIVE_ARTIFACT === "true") {
      // A draft or an action still building may have a Git commit but no public assets.
      const response = await fetch(`https://github.com/aluvien/yezi-blog/releases/download/native-${remoteCommit}/SHA256SUMS`, {
        method: "HEAD", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(5_000),
      });
      preparing = !response.ok && response.status !== 302;
    }
    return cacheGithubVersionStatus({
      status: localCommit === remoteCommit ? "up-to-date" : "outdated",
      localCommit: shortCommit(localCommit),
      remoteCommit: shortCommit(remoteCommit),
      ...(preparing !== undefined ? { preparing } : {}),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : "未知错误";
    console.warn(`[github-version-check] ${detail}`);
    return cacheGithubVersionStatus({
      status: "unavailable",
      error: "暂时无法连接 GitHub 检查最新版本，请稍后重试",
    });
  }
}
