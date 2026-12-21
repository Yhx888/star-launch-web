// 只在浏览器边界访问本地进度。回放和单步模拟不读写玩家存档。
const STORAGE_KEY = "star-launch-progress-v1";

export interface SavedProgress {
  bestOrbit: number;
  freeFlightUnlocked: boolean;
}

const DEFAULT_PROGRESS: SavedProgress = {
  bestOrbit: 0,
  freeFlightUnlocked: false
};

function readProgress(): SavedProgress | undefined {
  let stored: string | null;
  try {
    stored = localStorage.getItem(STORAGE_KEY);
  } catch {
    // 无法读取时不能判断旧纪录高低，本次只允许使用默认值，禁止覆盖。
    return undefined;
  }
  try {
    if (!stored) return { ...DEFAULT_PROGRESS };
    // 旧存档可能残留 muted 等已废弃字段，只取仍支持的键保持容错
    const parsed = JSON.parse(stored) as Partial<SavedProgress>;
    return {
      // JSON.parse 可将 1e999 解析为 Infinity，必须拦截非有限数值
      bestOrbit: typeof parsed.bestOrbit === "number" && Number.isFinite(parsed.bestOrbit) && parsed.bestOrbit >= 0
        ? parsed.bestOrbit : DEFAULT_PROGRESS.bestOrbit,
      freeFlightUnlocked: typeof parsed.freeFlightUnlocked === "boolean" ? parsed.freeFlightUnlocked : DEFAULT_PROGRESS.freeFlightUnlocked
    };
  } catch {
    return { ...DEFAULT_PROGRESS };
  }
}

export function loadProgress(): SavedProgress {
  return readProgress() ?? { ...DEFAULT_PROGRESS };
}

function saveProgress(progress: SavedProgress): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
  } catch {
    // 存档不可用不应影响飞行。
  }
}

export function saveBestOrbit(apoapsis: number): void {
  if (!Number.isFinite(apoapsis) || apoapsis <= 0) return;
  const current = readProgress();
  if (!current || (current.freeFlightUnlocked && apoapsis <= current.bestOrbit)) return;
  saveProgress({ bestOrbit: Math.max(apoapsis, current.bestOrbit), freeFlightUnlocked: true });
}
