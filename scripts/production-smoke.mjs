import { once } from "node:events";
import sharp from "sharp";
import Database from "better-sqlite3";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const standaloneServer = path.join(root, ".next", "standalone", "server.js");
if (!fs.existsSync(standaloneServer)) {
  throw new Error("未找到 standalone 构建产物；请先运行 npm run build");
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function reserveLoopbackPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  if (!address || typeof address === "string") throw new Error("无法分配本地 smoke 端口");
  return address.port;
}

async function waitForResponse(url, childOutput) {
  let lastError = "服务尚未开始监听";
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return response;
      lastError = `HTTP ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await wait(250);
  }
  throw new Error(`standalone 服务启动超时：${lastError}\n${childOutput()}`);
}

async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exited = once(child, "exit");
  child.kill("SIGTERM");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 5_000);
  timeout.unref();
  await exited;
  clearTimeout(timeout);
}

const smokeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "yezi-production-smoke-"));
// Production artifacts must work after moving out of the build directory.
const runtimeRoot = path.join(smokeRoot, "runtime");
fs.mkdirSync(path.join(runtimeRoot, ".next"), { recursive: true });
fs.mkdirSync(path.join(runtimeRoot, "scripts"));
fs.cpSync(path.join(root, ".next", "standalone"), path.join(runtimeRoot, ".next", "standalone"), { recursive: true });
fs.cpSync(path.join(root, ".next", "static"), path.join(runtimeRoot, ".next", "static"), { recursive: true });
if (fs.existsSync(path.join(root, "public"))) fs.cpSync(path.join(root, "public"), path.join(runtimeRoot, "public"), { recursive: true });
for (const name of ["start-standalone.mjs", "runtime-env.mjs", "maintain-db.mjs"]) fs.copyFileSync(path.join(root, "scripts", name), path.join(runtimeRoot, "scripts", name));
fs.symlinkSync(path.join(runtimeRoot, ".next", "standalone", "node_modules"), path.join(runtimeRoot, "node_modules"), "dir");
const port = await reserveLoopbackPort();
const output = [];
const child = spawn(process.execPath, [path.join(runtimeRoot, "scripts", "start-standalone.mjs")], {
  cwd: runtimeRoot,
  env: {
    ...process.env,
    NODE_ENV: "production",
    HOSTNAME: "127.0.0.1",
    PORT: String(port),
    BLOG_ROOT: smokeRoot,
    BLOG_DB_PATH: path.join(smokeRoot, "data", "blog.db"),
    NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${port}`,
    ADMIN_PASSWORD: "production-smoke-password",
    SESSION_COOKIE_SECURE: "false",
    TRUST_PROXY: "true",
  },
  stdio: ["ignore", "pipe", "pipe"],
});

for (const stream of [child.stdout, child.stderr]) {
  stream?.on("data", (chunk) => {
    output.push(String(chunk));
    while (output.join("").length > 12_000) output.shift();
  });
}

try {
  const baseUrl = `http://127.0.0.1:${port}`;
  const page = await waitForResponse(`${baseUrl}/`, () => output.join(""));
  const csp = page.headers.get("content-security-policy") || "";
  if (!csp.includes("default-src 'self'")) throw new Error("standalone 响应缺少生产 CSP");
  if (csp.includes("script-src 'self' 'unsafe-inline'")) throw new Error("生产 CSP 仍允许任意内联脚本");
  const nonce = csp.match(/script-src[^;]*'nonce-([^']+)'/)?.[1];
  if (!nonce) throw new Error("生产 CSP 缺少 per-request nonce");
  const pageHtml = await page.text();
  if (!pageHtml.includes(`nonce=\"${nonce}\"`)) throw new Error("页面主题脚本或框架脚本未携带 CSP nonce");

  const fontManifest = JSON.parse(fs.readFileSync(path.join(root, "public/fonts/subsets/manifest.json"), "utf8"));
  const font = fontManifest.files.find((file) => file.file.includes("noto-serif-sc-400-common-ui-"));
  const extended = fontManifest.files.find((file) => file.source === "noto-serif-sc-400-cjk-ext.woff2");
  if (!font || !extended) throw new Error("未找到正文中文字体分片");
  const stylesheets = [...pageHtml.matchAll(/href="([^" ]+\.css(?:\?[^" ]*)?)"/g)].map(([, href]) => href);
  const deferred = stylesheets.find((href) => /^\/fonts\/subsets\/faces-[0-9a-f]{12}\.css$/.test(href));
  if (!deferred) throw new Error("缺少无脚本访问时使用的扩展字体样式");
  const checkCache = (response) => {
    const cache = response.headers.get("cache-control") ?? "";
    if (!cache.includes("max-age=31536000") || !cache.includes("immutable")) {
      throw new Error(`字体资源缓存策略不符 ${response.url}`);
    }
  };
  const warmup = fs.readdirSync(path.join(root, "public/fonts/subsets"))
    .find(name => /^warmup-[a-f0-9]{12}\.json$/.test(name));
  if (!warmup) throw new Error("缺少字体后台缓存清单");
  const planResponse = await fetch(`${baseUrl}/fonts/subsets/${warmup}`);
  checkCache(planResponse);
  const plan = await planResponse.json();
  if (!plan.common.includes(font.file) || !plan.extended.includes(extended.file)) {
    throw new Error("字体后台缓存清单不完整");
  }
  let hasUiFont = false;
  for (const href of new Set(stylesheets)) {
    const response = await fetch(new URL(href, baseUrl));
    if (!response.ok) throw new Error(`页面样式加载失败：HTTP ${response.status}`);
    const css = await response.text();
    if (href === deferred) {
      checkCache(response);
      if (!css.includes(extended.file)) throw new Error("扩展字形样式缺少字体分片");
    } else {
      if (css.includes(extended.file)) throw new Error("首屏样式不应包含扩展字形");
      if (css.includes(font.file)) hasUiFont = true;
    }
  }
  if (!hasUiFont) throw new Error("首屏样式缺少导航字体分片");
  for (const file of [font, extended]) {
    const response = await fetch(`${baseUrl}/fonts/subsets/${file.file}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (!response.ok || bytes.toString("ascii", 0, 4) !== "wOF2" || bytes.length !== file.bytes) {
      throw new Error(`standalone 中文字体分片不可用 ${file.file}`);
    }
    checkCache(response);
  }

  // A new installation starts with generic fonts. Verify the relocated package
  // can generate and serve its own home fonts without a source tree or Python.
  const preloads = (html) => html.split("</head>")[0].match(/<link [^>]+>/g)?.filter(
    (tag) => tag.includes('rel="preload"') && tag.includes('as="font"') && tag.includes('href="/fonts/home/'),
  ) || [];
  for (const route of ["/", "/life"]) {
    let html;
    let fonts;
    for (let attempt = 0; attempt < 40; attempt++) {
      html = await (await fetch(baseUrl + route)).text();
      fonts = [...html.matchAll(/url\("(\/fonts\/home\/[a-f0-9]{24}\/[a-z0-9-]+\.woff2)"\)/g)].map((match) => match[1]);
      if (route === "/life" ? fonts.length === 3 : fonts.some((url) => url.endsWith("/noto-serif-sc-400.woff2"))) break;
      await wait(100);
    }
    const tags = preloads(html);
    if (route === "/") {
      if (tags.length || !fonts.some((url) => url.endsWith("/noto-serif-sc-400.woff2"))) {
        throw new Error("首页应保留正文字体包，将预载优先级留给首图和样式表");
      }
    } else {
      if (!html.includes('class="content__inner memo-page"')) throw new Error("小记首份 HTML 缺少时间线样式");
      const title = fonts.find((url) => url.endsWith("/noto-serif-sc-600.woff2"));
      if (fonts.length !== 3 || !title || tags.length !== 1 || !tags[0].includes(title) || !/crossorigin=/i.test(tags[0])) {
        throw new Error(`小记应生成三个字体包，只预载时间线标题\n${output.join("")}`);
      }
    }
    for (const href of fonts) {
      const response = await fetch(baseUrl + href);
      checkCache(response);
      if (!response.ok || Buffer.from(await response.arrayBuffer()).toString("ascii", 0, 4) !== "wOF2") {
        throw new Error(`字体文件不可用 ${href}`);
      }
    }
  }
  const filtered = await (await fetch(baseUrl + "/life?q=filter")).text();
  if (preloads(filtered).length) throw new Error("搜索页不应生成动态字体包");

  // Public HTTPS terminates at Nginx while Node speaks HTTP. Test the same
  // forwarded scheme that previously turned /image into an HTTPS loopback proxy.
  const uploads = path.join(smokeRoot, "data", "uploads");
  fs.mkdirSync(uploads, { recursive: true });
  fs.writeFileSync(path.join(uploads, "deployment-smoke.png"), await sharp({ create: { width: 16, height: 16, channels: 3, background: "#2176ff" } }).png().toBuffer());
  const optimized = await fetch(`${baseUrl}/image?url=%2Fuploads%2Fdeployment-smoke.png&w=64&q=72`, {
    headers: { "x-forwarded-proto": "https", "x-forwarded-host": "blog.example.invalid" },
  });
  if (!optimized.ok || !(optimized.headers.get("content-type") || "").startsWith("image/")) {
    throw new Error(`HTTPS 代理图片优化失败：HTTP ${optimized.status}`);
  }

  const api = await waitForResponse(`${baseUrl}/api/v1/search?q=standalone-smoke`, () => output.join(""));
  const body = await api.json();
  if (!body || typeof body !== "object" || !Array.isArray(body.data) || !body.meta) {
    throw new Error("standalone 搜索接口返回格式异常");
  }

  // Account protection must stop password verification even from fresh IPs.
  for (let index = 0; index < 25; index += 1) {
    await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl, "x-real-ip": `198.51.100.${index + 1}` },
      body: JSON.stringify({ password: "wrong-password" }),
    });
  }
  const validLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl, "x-real-ip": "198.51.100.201" },
    body: JSON.stringify({ password: "production-smoke-password" }),
  });
  if (validLogin.status !== 429 || validLogin.headers.has("set-cookie")) throw new Error("全局登录保护未拦截锁定期内的新来源");
  // Expire only this isolated smoke database's counters to verify recovery.
  const smokeDatabase = new Database(path.join(smokeRoot, "data", "blog.db"));
  try { smokeDatabase.prepare("UPDATE login_attempts SET first_failed_at = ?, blocked_until = ?").run(Date.now() - 16 * 60_000, Date.now() - 1); }
  finally { smokeDatabase.close(); }

  for (let index = 0; index < 5; index += 1) {
    await fetch(`${baseUrl}/api/admin/login`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl, "x-real-ip": "198.51.100.220" },
      body: JSON.stringify({ password: "wrong-password" }),
    });
  }
  const blockedLogin = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl, "x-real-ip": "198.51.100.220" },
    body: JSON.stringify({ password: "production-smoke-password" }),
  });
  if (blockedLogin.status !== 429) throw new Error("单 IP 登录保护未拒绝锁定期内的登录尝试");
  const validLoginAfterIpLock = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: baseUrl, "x-real-ip": "198.51.100.221" },
    body: JSON.stringify({ password: "production-smoke-password" }),
  });
  if (!validLoginAfterIpLock.ok) throw new Error("单 IP 锁定不应影响其他可信来源的正确密码");
  const adminCookie = validLoginAfterIpLock.headers.get("set-cookie")?.split(";", 1)[0] || "";
  if (!adminCookie) throw new Error("standalone 登录未返回管理员会话 Cookie");

  // Exercise the production-bundled native QQ Music loader without contacting
  // QQ. This catches webpack rewriting createRequire.resolve() into a numeric
  // module id, which only fails in standalone builds and cannot be reproduced
  // by source-level unit tests.
  const nativeQQRuntime = await fetch(`${baseUrl}/api/admin/qq-music?op=native-runtime`, {
    headers: { cookie: adminCookie, origin: baseUrl },
  });
  if (!nativeQQRuntime.ok || (await nativeQQRuntime.json())?.ready !== true) {
    throw new Error(`QQ 音乐原生登录运行时校验失败：HTTP ${nativeQQRuntime.status}`);
  }

  async function uploadSizedText(endpoint, bytes, expectedStatus = 200) {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(bytes)], `smoke-${bytes}.txt`, { type: "text/plain" }));
    form.append("original", "true");
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method: "POST",
      headers: { cookie: adminCookie, origin: baseUrl, "x-yezi-csrf": "1" },
      body: form,
      signal: AbortSignal.timeout(30_000),
    });
    if (response.status !== expectedStatus) {
      throw new Error(`${endpoint} ${bytes} 字节上传预期 ${expectedStatus}，实际 ${response.status}`);
    }
  }

  await uploadSizedText("/api/admin/upload", 11 * 1024 * 1024);
  await uploadSizedText("/api/moments/upload", 20 * 1024 * 1024);
  const oversizedUpload = await fetch(`${baseUrl}/api/admin/upload`, {
    method: "POST",
    headers: {
      cookie: adminCookie,
      origin: baseUrl,
      "x-yezi-csrf": "1",
      "content-type": "multipart/form-data; boundary=smoke",
    },
    body: new Uint8Array(21 * 1024 * 1024 + 1),
    signal: AbortSignal.timeout(30_000),
  });
  if (oversizedUpload.status !== 413) throw new Error(`21 MiB 以上上传未返回 413：${oversizedUpload.status}`);
  const unauthenticatedUpload = await fetch(`${baseUrl}/api/moments/upload`, {
    method: "POST",
    headers: { origin: baseUrl, "x-yezi-csrf": "1" },
    body: new FormData(),
  });
  if (unauthenticatedUpload.status !== 401) throw new Error("未认证上传未返回 401");

  const discovery = await waitForResponse(`${baseUrl}/api/v1`, () => output.join(""));
  const discoveryBody = await discovery.json();
  if (discovery.headers.get("x-api-version") !== "v1" || discoveryBody?.endpoints?.site !== "/api/v1/site") {
    throw new Error("standalone App API 发现信息异常");
  }

  const site = await waitForResponse(`${baseUrl}/api/v1/site`, () => output.join(""));
  const siteBody = await site.json();
  if (!siteBody?.data || typeof siteBody.data.name !== "string" || !Array.isArray(siteBody.data.navigation)) {
    throw new Error("standalone App API 站点配置异常");
  }
  if (siteBody.data.url !== baseUrl) throw new Error("生产站点地址被构建环境固定，未读取运行时配置");
  const initialCloud = await (await fetch(`${baseUrl}/api/admin/v1/backups/cloud`, { headers: { cookie: adminCookie } })).json();
  const savedUrl = "https://runtime-site.example";
  const changed = await fetch(`${baseUrl}/api/admin/v1/settings`, {
    method: "PATCH",
    headers: { cookie: adminCookie, origin: baseUrl, "x-yezi-csrf": "1", "content-type": "application/json" },
    body: JSON.stringify({ site_url: savedUrl }),
  });
  if (!changed.ok) throw new Error(`生产后台保存网站地址失败：HTTP ${changed.status}`);
  const updatedSite = await (await fetch(`${baseUrl}/api/v1/site`)).json();
  if (updatedSite.data.url !== savedUrl) throw new Error("生产网站地址保存后未立即生效");
  const updatedCloud = await (await fetch(`${baseUrl}/api/admin/v1/backups/cloud`, { headers: { cookie: adminCookie } })).json();
  if (updatedCloud.data.settings.siteId !== initialCloud.data.settings.siteId || updatedCloud.data.settings.siteLabel !== "runtime-site.example") {
    throw new Error("生产域名变更未保留备份归属或更新备份域名");
  }
  for (const route of ["/sitemap.xml", "/robots.txt", "/rss.xml"]) {
    const response = await fetch(`${baseUrl}${route}`);
    if (!response.ok || !(await response.text()).includes(savedUrl) || !response.headers.get("cache-control")?.includes("no-store")) {
      throw new Error(`生产域名变更未立即更新 ${route} 或仍有旧域名缓存`);
    }
  }
  console.log(`production smoke passed: relocated standalone + subset fonts + SQLite + FTS + CSP + HTTPS images on ${baseUrl}`);
} finally {
  await stop(child);
  fs.rmSync(smokeRoot, { recursive: true, force: true });
}
