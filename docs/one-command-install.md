# 原生预构建安装

支持 Debian 11+、Ubuntu 22.04+ 的 Linux x86_64 / ARM64。普通 Linux、宝塔和 aaPanel 共用一个安装器。服务器直接运行 Node.js、PM2 和 Nginx，QQ 音乐内置于博客进程。预留至少 6 GiB 磁盘、1 GiB 内存与 swap 合计空间。1Panel 暂未适配。

## 无面板，一条命令

先把域名解析到服务器，开放公网 80、443 端口。将 `example.com` 替换为实际域名，在服务器执行：

```bash
curl -fsSL https://raw.githubusercontent.com/aluvien/yezi-blog/main/scripts/install.sh | sudo bash -s -- --domain example.com --https --accept-acme-terms --yes
```

root 用户可去掉 `sudo`。去掉 `--yes` 可先查看安装计划并确认。省略 `--domain` 时会在终端询问域名。`--https --accept-acme-terms` 启用 Let’s Encrypt，并表示接受其[服务条款](https://letsencrypt.org/repository/)。DNS、云防火墙和安全组需在服务器提供商处设置。

安装完成后，终端显示网页向导地址和初始后台密码。非交互执行时，可在服务器读取博客目录下权限为 `0600` 的 `.env.local`，后台密码位于 `ADMIN_PASSWORD`。

## 宝塔与 aaPanel，面板内安装

1. 在软件商店安装 **Nginx** 和 **Node.js 版本管理器**，确认面板有 PM2 项目管理功能。
2. 在 GitHub 的[最新版发布](https://github.com/aluvien/yezi-blog/releases/latest)下载 `yezi-native-panel.zip`。
3. 在面板的软件商店打开「第三方应用 → 导入插件」。aaPanel 英文界面在 **App Store → Third-party Applications → Import Plugins**。上传 ZIP 并确认导入。
4. 打开「叶子博客原生安装器」，填写域名，点击「开始安装」。端口默认 3030。已解析域名并同意 Let’s Encrypt 条款时，可勾选自动 HTTPS。
5. 启用自动 HTTPS 时，证书和站点 HTTPS 检查都通过后，插件会显示「查看初始密码」和「打开网页向导」。在面板的 Node 项目列表中可管理 `yezi-blog`。

在安装器选用 HTTP 时，应先用面板配置 HTTPS，再通过公网登录。将博客 `.env.local` 中的 `NEXT_PUBLIC_SITE_URL` 改为 HTTPS 地址，设置 `SESSION_COOKIE_SECURE=true` 和 `DEPLOY_DIRECT_HTTP=false`，然后在面板重启 PM2 项目。后台「站点设置」若已有网站地址，也应更新到 HTTPS。自动 HTTPS 由 Certbot 续期，使用面板接管证书时应停用对应的 Certbot 续期配置。

面板组件缺失或导入功能不可用时，可用该面板的终端执行同一条命令。安装器会识别宝塔或 aaPanel 并复用面板 Nginx。没有对外可用的域名时可以省略 `--https --accept-acme-terms`，待 HTTPS 配置完成后再通过公网登录。

## DNS 或 HTTPS 安装暂停

| 面板状态 | 如何继续 |
| --- | --- |
| 等待域名解析 | 检查域名拼写和 A／AAAA 记录，等 DNS 生效后点击「重新检查 DNS」。 |
| 博客已启动，等待 HTTPS | 按面板提示处理后点击「重试证书」。常见原因包括 DNS 指向错误、公网 80 端口不可达、代理拦截验证文件、CAA 配置、签发限额和 HTTPS 检查失败。 |

开启自动 HTTPS 后，等待证书期间，安装器的 HTTP 站点仅接受证书验证请求，后台登录和初始化向导也保持关闭。已完成的安装步骤会写入安装记录，重试时保留发布包、数据、开机启动配置和初始密码。需要查看 Certbot 原始错误时，打开面板文件管理中的 `/var/lib/yezi-panel-installer/install.log`。无面板安装会在终端显示原因，修好后使用原命令继续。[Let’s Encrypt HTTP-01 验证说明](https://letsencrypt.org/docs/challenge-types/#http-01-challenge)

## 网页初始化或恢复备份

打开 `https://example.com/admin/setup`，使用初始密码登录。

- **新建站点**。填写站点名称，点击「开始使用」进入后台。其余信息可在「站点设置」补充。
- **恢复备份**。点「前往备份恢复」。可上传从后台下载的完整 `.tar.gz` 备份（最大 1 GiB），校验后查看预览。云备份需要连接原 WebDAV，导入旧站导出的恢复密钥，然后选择备份、预览并确认恢复。旧域名的备份可在「浏览其他备份」中找到。恢复完成后重新登录，查看文章、图片和站点设置。迁移域名时检查后台的网站地址。

恢复保留新服务器的后台密码、运行路径、PM2、环境文件和云端连接配置，导入博客数据库、附件和应用持久化状态。Telegram、LLM 和 APNs 等密钥需对照完整备份中的配置补回，服务器证书和面板配置需在新服务器配置。QQ 音乐登录失效时可在后台重新扫码。

## 构建、安装和更新

GitHub Actions 为两种架构构建并启动测试，通过后将发布包和 SHA-256 校验清单发布到 Releases。安装器按提交选取对应构建，准备 Node 22、PM2、Nginx、可选 HTTPS、开机启动及环境配置，然后用 SQLite FTS5、Sharp、服务健康接口和域名反代检查验证安装。下载包包含编译产物和生产依赖，应用安装无需本机 npm 构建。首次装 PM2 时可能用到 npm。

| 项目 | 默认值 |
| --- | --- |
| 博客目录 | `/www/wwwroot/<域名>` |
| 博客监听 | `127.0.0.1:3030` |
| 首次设置 | `/admin/setup` |
| 日常后台 | `/admin` |

使用 `--dir` 和 `--port` 可自定义博客目录或回环端口。遇到同域名、同端口、同名项目或有数据的目录，安装器会停止。中断后使用相同参数重试，保留安装记录、初始密码和已完成步骤。完成后再次执行安装命令会检查服务。保留博客目录中的 `.yezi-install.json` 以便识别本次安装。

预构建安装的站点在后台点击「同步 GitHub」时，会等待最新提交的公开发布包，下载、校验并预检，再短暂重启切换。已有站点沿用各自的更新配置。如果确实要在新服务器本机构建，可显式传 `--build-from-source`，需至少 2 GiB 内存与 swap 合计空间。预构建发布失败时，安装器会提示等待或使用该参数。

已有完整源码时可直接执行 `sudo python3 scripts/install/install.py --domain example.com --check` 预检查，无需修改系统。远程 Bash 入口在缺少 Python、Git 等启动依赖时会先安装它们。

## 验证

```bash
bash -n scripts/install.sh
python3 -m unittest discover -s tests -p install_test.py
npm run test:e2e -- e2e/first-run-setup.spec.ts e2e/backup-restore-upload.spec.ts e2e/cloud-backup.spec.ts
```

GitHub CI 对 Linux x86_64、ARM64 的打包产物执行 standalone 启动测试。不同版本面板的导入菜单可能有所差异，面板插件采用[宝塔插件格式](https://www.bt.cn/data/BT-Panel-Plugin-Doc.pdf)与 [aaPanel 第三方插件接口](https://www.aapanel.com/forum/d/1018-aapanel-third-party-plugin-development-documentation)。
