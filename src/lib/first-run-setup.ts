import fs from "node:fs";
import path from "node:path";
import { getProjectRoot } from "@/lib/uploads";

export const INSTALL_HTTPS_PENDING_MESSAGE = "站点正在等待 HTTPS 配置完成，请在安装器中继续。";

export function hasPendingInstallHttps(): boolean {
  return fs.existsSync(path.join(getProjectRoot(), ".yezi-https-pending"));
}

function markerPath(): string {
  // Keep installation state outside SQLite and data/ so restoring an older
  // site's backup cannot bring the installer back or write its own marker.
  return path.join(getProjectRoot(), ".yezi-setup-pending");
}

export function hasPendingFirstRunSetup(): boolean {
  return fs.lstatSync(markerPath(), { throwIfNoEntry: false })?.isFile() === true;
}

export function finishFirstRunSetup(): void {
  if (hasPendingFirstRunSetup()) fs.rmSync(markerPath(), { force: true });
}
