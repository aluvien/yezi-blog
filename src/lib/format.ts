/** 前台用相对时间：x分钟前/x小时前/x天前，超过 7 天显示日期 */
export function formatRelativeTime(iso: string): string {
  const t = parseDate(iso).getTime();
  if (Number.isNaN(t)) return iso;
  const diff = Date.now() - t;
  if (diff < 60 * 1000) return "刚刚";
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`;
  return formatDateOnly(iso);
}

// 无时区的 ISO 日期时间沿用原来东八区浏览器的解释方式。
function parseDate(iso: string): Date {
  const localDateTime = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?$/;
  return new Date(localDateTime.test(iso) ? `${iso.replace(" ", "T")}+08:00` : iso);
}

const shanghaiDateTime = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function dateParts(iso: string): Record<string, string> | null {
  const date = parseDate(iso);
  if (Number.isNaN(date.getTime())) return null;
  return Object.fromEntries(shanghaiDateTime.formatToParts(date).map(({ type, value }) => [type, value]));
}

export function formatDateOnly(iso: string): string {
  const parts = dateParts(iso);
  if (!parts) return iso;
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function formatDate(iso: string): string {
  const parts = dateParts(iso);
  if (!parts) return iso;
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}
