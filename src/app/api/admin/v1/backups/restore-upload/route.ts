import { adminError, adminSuccess, authorizeAdminApi } from "@/lib/admin-api";
import { prepareUploadedBackup } from "@/lib/cloud-backup";
import { MAX_BACKUP_UPLOAD_BYTES } from "@/lib/cloud-backup-types";
import { isCloudRestoreActive } from "@/lib/cloud-restore-guard";
import { isDeploymentWriteHoldActive } from "@/lib/deploy-write-guard";
import { hasPendingInstallHttps, INSTALL_HTTPS_PENDING_MESSAGE } from "@/lib/first-run-setup";
import { requestContentType } from "@/lib/request-security";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (hasPendingInstallHttps()) {
    return adminError("INSTALL_HTTPS_PENDING", INSTALL_HTTPS_PENDING_MESSAGE, 503);
  }
  if (isCloudRestoreActive() || isDeploymentWriteHoldActive()) {
    return adminError("WRITE_HOLD", "正在恢复数据或切换版本，请稍后重试。", 503);
  }
  const auth = await authorizeAdminApi(request);
  if (!auth.ok) return auth.response;
  if (requestContentType(request) !== "application/gzip" || !request.body) {
    return adminError("INVALID_BACKUP", "请选择博客生成的完整 .tar.gz 备份文件。", 415);
  }
  if (Number(request.headers.get("content-length")) > MAX_BACKUP_UPLOAD_BYTES) {
    return adminError("PAYLOAD_TOO_LARGE", "备份超过 1 GiB 上传上限。", 413);
  }
  try {
    return adminSuccess(await prepareUploadedBackup(request.body, request.signal));
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    return adminError("BACKUP_UPLOAD_FAILED",
      /^(备份|另一个|上次恢复)/.test(message) ? message : "无法上传或校验备份，请稍后重试。", 409);
  }
}
