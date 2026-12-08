#!/usr/bin/env bash
set -euo pipefail

case "${1:-}" in
  install)
    # aaPanel sets the imported plugin tree to mode 0600 before invoking this.
    chmod 700 /www/server/panel/plugin/yezi_native
    ;;
  uninstall)
    # The panel removes the plugin. Its job record and website stay on disk.
    ;;
  *) exit 2 ;;
esac
