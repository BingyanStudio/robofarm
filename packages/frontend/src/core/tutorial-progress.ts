// 农业入门进度: 仅保存在浏览器本地。
// 关卡树、单人二级菜单与教程页面共用这一处读写逻辑。
const COMPLETED_KEY = 'robofarm.tutorial.completed';
const CODE_PREFIX = 'robofarm.tutorial.code.';

export function loadTutorialProgress(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(COMPLETED_KEY) ?? '[]');
    return new Set(
      Array.isArray(raw) ? raw.filter((id): id is string => typeof id === 'string') : [],
    );
  } catch {
    return new Set();
  }
}

export function markTutorialCompleted(id: string): void {
  const completed = loadTutorialProgress();
  if (completed.has(id)) return;
  completed.add(id);
  localStorage.setItem(COMPLETED_KEY, JSON.stringify([...completed]));
}

export function resetTutorialProgress(): void {
  localStorage.removeItem(COMPLETED_KEY);
}

export function loadTutorialCode(id: string): string | null {
  return localStorage.getItem(CODE_PREFIX + id);
}

export function saveTutorialCode(id: string, code: string): void {
  localStorage.setItem(CODE_PREFIX + id, code);
}

export function resetTutorialCode(id: string): void {
  localStorage.removeItem(CODE_PREFIX + id);
}
