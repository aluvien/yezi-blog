#!/usr/bin/env bash
set -euo pipefail
: "${RUNNER_TEMP:?}" "${GITHUB_SHA:?}" "${RELEASE_RECIPIENT_CERT:?}"
umask 077
out=$(mktemp -d "$RUNNER_TEMP/yezi-package.XXXXXXXX")
trap 'rm -rf "$out"' EXIT
printf '%s\n' "$RELEASE_RECIPIENT_CERT" > "$out/recipient.crt"
node --input-type=module <<'JS'
import fs from "node:fs";
fs.writeFileSync(".next/release.json", JSON.stringify({
  commit: process.env.GITHUB_SHA, arch: process.arch, platform: process.platform, nodeABI: process.versions.modules,
  site: process.env.NEXT_PUBLIC_SITE_URL, origins: process.env.SERVER_ACTION_ALLOWED_ORIGINS || ""
}));
JS
# Keep root production dependencies for maintenance, backup and the QQ adapter.
npm prune --omit=dev --ignore-scripts --no-audit --no-fund
node -e 'const db = require("better-sqlite3")(":memory:"); db.exec("CREATE VIRTUAL TABLE probe USING fts5(content)"); db.close()'
tar --exclude='.env*' --exclude='.next/standalone/data' --exclude='.next/standalone/.next/cache' \
  --exclude=node_modules/.cache --exclude='node_modules/@next/swc-*' -cf - .next/standalone .next/static .next/BUILD_ID .next/release.json node_modules | gzip -3 > "$out/runtime.tgz"
openssl cms -encrypt -binary -aes-256-cbc -stream -outform DER -in "$out/runtime.tgz" \
  -out "$RUNNER_TEMP/runtime.cms" "$out/recipient.crt"

