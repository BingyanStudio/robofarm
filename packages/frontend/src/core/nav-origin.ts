// 记录从右侧索引进入完整手册前的页面, 供手册左上角返回按钮回到来源页。
const STORAGE_KEY = 'robofarm.manualBack';
let pendingBack: string | null = null;

function currentHash(): string {
  return location.hash || '#/menu';
}

/** 右侧索引导航到完整手册前调用; 已在手册内时保留最初来源。 */
export function rememberManualOrigin(): void {
  const current = currentHash();
  if (current.startsWith('#/manual')) return;
  pendingBack = current;
  try {
    sessionStorage.setItem(STORAGE_KEY, current);
  } catch {
    // sessionStorage 不可用时使用内存值
  }
}

/** 手册挂载时消费一次来源页; 无来源时返回 null。 */
export function takePendingManualBack(): string | null {
  let stored: string | null = null;
  try {
    stored = sessionStorage.getItem(STORAGE_KEY);
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // 忽略存储异常
  }
  const value = pendingBack ?? stored;
  pendingBack = null;
  return value && !value.startsWith('#/manual') ? value : null;
}
