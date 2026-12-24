# 站点字体

经典主题保留 Noto Serif SC（400 / 600）和 LXGW WenKai Lite（400）的原始字形。
浏览器通过 `unicode-range` 按需获取中文分片。常用拉丁字母、数字和标点使用单独的小分片，其他符号沿用原文件。所有字体使用 `font-display: swap`。

导航用字和前两组高频字的规则随主样式加载。其余规则通过根布局里的脚本异步加载，
关闭 JavaScript 时由 `noscript` 引入同一份样式。页面先按需下载用到的分片，满足下述条件后才会预取其余中文分片。
首次绘制允许短暂显示系统回退字体，测量时应分别记录 LCP 和字体加载完成时间。

## 首页字体包

首页从公开卡片、导航、站点简介和标题中，按字体及字重选择常用汉字。正文最多选 192 个，
站点和简介最多选 128 个，标题最多选 96 个。所有页面仍保留完整通用分片，覆盖其他汉字和扩展区。
当前内容的字体包准备好后，首页才会插入对应的 `@font-face` 规则，沿用原始字体名、字重和字号。

首次安装、发布和编辑后，后台会合并短时间内的变更。独立的 Node 进程只接收去重、排序后的字符集，
用 HarfBuzz 裁剪字体并生成 WOFF2，完成后退出。正文、简介、标题三个包分别对各自的源字体、字重和字符集取摘要。
更新文章后只生成缺失的包。没有变化的字符集沿用原地址，浏览器能继续复用缓存。
字体包保存在 `data/home-fonts/`。清理时每种字体保留最近使用的至少四版，并保留 24 小时内使用过的版本。
旧格式及没有专属标记的目录不会自动删除。
首页每次都核对当前内容，缺少文件时先使用通用分片并触发生成。生成失败时等待一分钟后再尝试，
不影响正常阅读。首次生成、内容更新后的过渡期及超出预算的文本可能需要额外下载通用分片。

正常部署使用 `npm run build` 的独立生产包。请保留 `runtime/` 里的脚本、压缩的原字体输入和
构建自动收集的 HarfBuzz 模块。应用需要对数据目录有写入权限。版本化字体可长期缓存，缺失的动态文件不应缓存。

## 首屏和后台缓存

- 首页首张卡片直接使用原字体。脚本在浏览器排版后按实际可见范围再向上下各扩展 120 像素，优先启用这些卡片的字体。其余卡片保留文字和交互，滚动接近后恢复原字体。首页加载完毕后解除限制，脚本未执行时沿用按需加载。
- 首页加载和当前字体就绪后静置 2 秒，浏览器按常用字、扩展字的顺序低优先级缓存三种字重的全部中文分片。当前共 344 个文件，约 6.43 MiB。使用浏览器 HTTP 缓存，单次只取一个文件，间隔至少 1 秒。用户操作时中断，静置 4 秒后再尝试。页面隐藏、离线或切走时暂停或终止。
- 仅在网络信息表明条件合适时预取。已知蜂窝、慢速网络、省流、无法识别网络、缺少 Web Locks 或无法保存进度时保留按需加载。浏览器可能只返回网络速度等级，无法保证识别所有计费网络。
- 各标签页用 Web Locks 协调下载，用 localStorage 记录清单版本和进度。24 小时内回到首页可继续，过期后重新检查 HTTP 缓存。清单地址按内容更新，发布文章不会重置分片进度。浏览器可随时回收缓存，预取不保证离线可用。
- 更新字体分组后，带内容摘要的 `subsets/warmup-*.json` 与 `src/lib/font-warmup.generated.ts` 必须随资源一起发布。

## 更新字库分片

生成结果已纳入源码，正常安装、构建和部署不需要 Python 或联网下载字体。
只有更新原始字体或调整分组时才需要重新生成：

```sh
python3 -m venv /tmp/yezi-font-tools
/tmp/yezi-font-tools/bin/python -m pip install -r scripts/font-subsets-requirements.txt
/tmp/yezi-font-tools/bin/python scripts/build-font-subsets.py
node --experimental-strip-types --import ./tests/register-alias.mjs --test tests/font-assets.test.mjs tests/home-fonts.test.mjs tests/font-warmup.test.mjs
```

- 输入：本目录原有的 `*-cjk-common.woff2`、`*-cjk-ext.woff2` 和 `*-latin.woff2`。
- 常用字分组：`scripts/font-character-order.txt` 保存基于 jieba 开源词典词频推导的字符次序，常用字集中、低频字使用更小分片。
- 扩展字分组参考：已随项目分发的 `chiron/css/vf.css`；未包含的字符仍完整保留。
- 生成器会同步更新 `subsets/*.woff2`、`subsets/manifest.json` 和首屏规则 `src/app/whono/styles/fonts.generated.css`。
- `src/app/whono/styles/latin.generated.css` 定义常用字符及剩余范围。构建用的无损字体数据保存在 `runtime/*.ttf.br`。
- 其余规则存放在 `subsets/faces-*.css`，`src/lib/font-styles.generated.ts` 记录对应 URL。请将这些文件一同提交。
- 生成器会重新读取分片二进制，检查字符映射无缺失、无重叠；不会读取数据库或网站内容。
- 原始字体文件保留为可复现的生成输入，运行时 CSS 不再引用整份中文字库。

版权与许可证见 `OFL-NotoSerifSC.txt`、`OFL-LXGW-WenKai-Lite.txt`，Chiron 见其目录中的许可证。
字频排序的数据来源与许可证见 `scripts/font-character-order-source.md`、`scripts/LICENSE-jieba.txt`。

反向代理应保留程序返回的缓存头。带内容摘要的字体分片、字形样式表和 Next.js 静态资源缓存一年，未版本化的字体和清单缓存 7 天。
不要使用统一的 `expires 1m` 覆盖这些响应。
