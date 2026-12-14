import { modules } from './modules.ts';

export const progressKey = 'nufsm-progress';
const moduleIds = new Set(modules.map(({ number }) => number));

export type Visit = { moduleId: string; sectionId: string | null };
export type Progress = { completed: string[]; lastVisited: Visit | null };
type GetStorage = () => Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const isModuleId = (value: unknown): value is string =>
  typeof value === 'string' && moduleIds.has(value);

export function parseProgress(raw: string | null): Progress {
  const empty: Progress = { completed: [], lastVisited: null };
  try {
    const value = JSON.parse(raw ?? 'null');
    if (!value || typeof value !== 'object') return empty;
    const stored: unknown[] = Array.isArray(value.completed) ? value.completed : [];
    const completed = [...new Set(stored.filter(isModuleId))];
    const visit = value.lastVisited;
    const lastVisited = isModuleId(visit?.moduleId) ? {
      moduleId: visit.moduleId,
      sectionId: typeof visit.sectionId === 'string' && visit.sectionId ? visit.sectionId : null,
    } : null;
    return { completed, lastVisited };
  } catch {
    return empty;
  }
}

export function mark(progress: Progress, moduleId: string): Progress {
  if (!isModuleId(moduleId) || progress.completed.includes(moduleId)) return progress;
  return { ...progress, completed: [...progress.completed, moduleId] };
}

export function unmark(progress: Progress, moduleId: string): Progress {
  return { ...progress, completed: progress.completed.filter((id) => id !== moduleId) };
}

export function resumeTarget(progress: Progress, sections: ReadonlySet<string>): Visit | null {
  const visit = progress.lastVisited;
  if (!visit || !isModuleId(visit.moduleId)) return null;
  return { ...visit, sectionId: visit.sectionId && sections.has(visit.sectionId) ? visit.sectionId : null };
}

export function readProgress(getStorage: GetStorage): Progress | null {
  try {
    return parseProgress(getStorage().getItem(progressKey));
  } catch {
    return null;
  }
}

export function updateProgress(getStorage: GetStorage, change: (progress: Progress) => Progress): Progress | null {
  try {
    const storage = getStorage();
    const progress = change(parseProgress(storage.getItem(progressKey)));
    storage.setItem(progressKey, JSON.stringify(progress));
    return progress;
  } catch {
    return null;
  }
}

export function clearProgress(getStorage: GetStorage): boolean {
  try {
    getStorage().removeItem(progressKey);
    return true;
  } catch {
    return false;
  }
}
