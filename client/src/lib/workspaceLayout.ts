export const WORKSPACE_LAYOUT_STORAGE_KEY = 'codecut-workspace-layout-v1';

export interface WorkspaceLayout {
  leftWidth: number;
  rightWidth: number;
  timelineHeight: number;
  leftOpen: boolean;
  rightOpen: boolean;
}

export type WorkspaceLayoutDimension = 'leftWidth' | 'rightWidth' | 'timelineHeight';

export const WORKSPACE_LAYOUT_DEFAULTS: WorkspaceLayout = Object.freeze({
  leftWidth: 288,
  rightWidth: 344,
  timelineHeight: 240,
  leftOpen: true,
  rightOpen: true,
});

export const WORKSPACE_LAYOUT_LIMITS: Record<WorkspaceLayoutDimension, { min: number; max: number }> = Object.freeze({
  leftWidth: Object.freeze({ min: 240, max: 380 }),
  rightWidth: Object.freeze({ min: 300, max: 440 }),
  timelineHeight: Object.freeze({ min: 180, max: 420 }),
});

export interface LayoutStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function clampLayoutValue(key: WorkspaceLayoutDimension, value: unknown): number {
  const limits = WORKSPACE_LAYOUT_LIMITS[key];
  const fallback = WORKSPACE_LAYOUT_DEFAULTS[key];
  if (!limits || !Number.isFinite(Number(value))) return fallback;
  return Math.min(limits.max, Math.max(limits.min, Number(value)));
}

export function sanitizeWorkspaceLayout(value: unknown): WorkspaceLayout {
  const source = (value && typeof value === 'object' ? value : {}) as Partial<WorkspaceLayout>;
  return {
    leftWidth: clampLayoutValue('leftWidth', source.leftWidth),
    rightWidth: clampLayoutValue('rightWidth', source.rightWidth),
    timelineHeight: clampLayoutValue('timelineHeight', source.timelineHeight),
    leftOpen: typeof source.leftOpen === 'boolean' ? source.leftOpen : WORKSPACE_LAYOUT_DEFAULTS.leftOpen,
    rightOpen: typeof source.rightOpen === 'boolean' ? source.rightOpen : WORKSPACE_LAYOUT_DEFAULTS.rightOpen,
  };
}

export function readWorkspaceLayout(storage?: LayoutStorageLike | null): WorkspaceLayout {
  if (!storage) return { ...WORKSPACE_LAYOUT_DEFAULTS };
  try {
    const saved = storage.getItem(WORKSPACE_LAYOUT_STORAGE_KEY);
    return saved ? sanitizeWorkspaceLayout(JSON.parse(saved)) : { ...WORKSPACE_LAYOUT_DEFAULTS };
  } catch {
    return { ...WORKSPACE_LAYOUT_DEFAULTS };
  }
}

export function writeWorkspaceLayout(storage: LayoutStorageLike | null | undefined, layout: Partial<WorkspaceLayout>): void {
  if (!storage) return;
  try {
    storage.setItem(WORKSPACE_LAYOUT_STORAGE_KEY, JSON.stringify(sanitizeWorkspaceLayout(layout)));
  } catch {
  }
}
