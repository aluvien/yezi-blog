#!/usr/bin/env bash
set -euo pipefail
: "${GITHUB_SHA:?}" "${1:?pass the output directory}"
[[ "$GITHUB_SHA" =~ ^[0-9a-f]{40}$ ]]
output=$1
mkdir -p "$output"
arch=$(node -p 'process.arch')
[[ "$(node -p 'process.platform')" = linux && "$arch" =~ ^(x64|arm64)$ ]]

node --input-type=module <<'JS'
import fs from "node:fs";
fs.writeFileSync(".next/native-install.json", JSON.stringify({
  commit: process.env.GITHUB_SHA, arch: process.arch, abi: process.versions.modules,
}));
JS
npm prune --omit=dev --ignore-scripts --no-audit --no-fund
node -e 'const db = require("better-sqlite3")(":memory:"); db.exec("CREATE VIRTUAL TABLE probe USING fts5(body)"); db.close(); require("sharp");'
name="yezi-blog-linux-$arch.tar.gz"
tar --exclude='.env*' --exclude='.next/standalone/data' --exclude='.next/standalone/.next/cache' \
  --exclude=node_modules/.cache --exclude='node_modules/@next/swc-*' \
  -cf - .next/standalone .next/static .next/BUILD_ID .next/native-install.json node_modules | gzip -3 > "$output/$name"
