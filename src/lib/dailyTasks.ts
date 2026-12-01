// Pure daily tasks logic. Bars link to a daily task through `task.dailyId`.
import { MAX_ITEMS, sameName, type DailyTask, type Task } from './types';

export function isDaily(task: Pick<Task, 'dailyId'>, dailyTasks: DailyTask[]): boolean {
  return !!task.dailyId && dailyTasks.some((f) => f.id === task.dailyId);
}

/** Places taken in the shared `MAX_ITEMS` limit: every daily task, plus every bar that isn't one. */
export function usedItems(tasks: Pick<Task, 'dailyId'>[], dailyTasks: DailyTask[]): number {
  return dailyTasks.length + tasks.filter((t) => !isDaily(t, dailyTasks)).length;
}

export function unlink(task: Task): Task {
  if (!task.dailyId) return task;
  const { dailyId: _, ...rest } = task;
  return rest;
}

export type ToggleResult = { dailyTasks: DailyTask[]; task: Task } | { error: 'full' };

/**
 * The Daily button on a bar.
 * - Linked bar: removes its daily task.
 * - A daily task with the same name exists: updates it to match the bar (color too) and links the bar.
 * - Otherwise: adds a new daily task, unless the list is full.
 */
export function toggleDaily(
  task: Task,
  dailyTasks: DailyTask[],
  makeId: () => string = () => crypto.randomUUID(),
): ToggleResult {
  if (isDaily(task, dailyTasks)) {
    return { dailyTasks: dailyTasks.filter((f) => f.id !== task.dailyId), task: unlink(task) };
  }
  const fields = { title: task.title.trim(), unit: task.unit, segments: task.segments, colorIndex: task.colorIndex };
  const match = dailyTasks.find((f) => sameName(f.title, task.title));
  if (match) {
    return {
      dailyTasks: dailyTasks.map((f) => (f.id === match.id ? { ...f, ...fields } : f)),
      task: { ...task, dailyId: match.id },
    };
  }
  if (dailyTasks.length >= MAX_ITEMS) return { error: 'full' };
  const daily: DailyTask = { id: makeId(), ...fields };
  return { dailyTasks: [...dailyTasks, daily], task: { ...task, dailyId: daily.id } };
}

/** Same name, type and length. Color doesn't count: Settings can't change it. */
export function sameDaily(a: DailyTask, b: DailyTask): boolean {
  return a.title === b.title && a.unit === b.unit && a.segments === b.segments;
}

/**
 * The shared limit if the settings list goes from `before` to `after`. Bars of removed
 * daily tasks stay as other bars; bars of edited ones stay linked.
 * - `room`: how many daily tasks fit next to the other bars;
 * - `full`: no more daily tasks can be added;
 * - `over`: the save would go past `MAX_ITEMS` and use more places than now (older saves
 *   can already be over the limit).
 */
export function itemsAfterEdit(
  tasks: Task[],
  before: DailyTask[],
  after: DailyTask[],
): { used: number; room: number; full: boolean; over: boolean } {
  const used = usedItems(tasks, after);
  const room = Math.max(0, MAX_ITEMS - (used - after.length));
  return { used, room, full: after.length >= room, over: used > MAX_ITEMS && used > usedItems(tasks, before) };
}

export type DailyFieldError = 'empty' | 'taken';

/**
 * Problems with each daily task's name, by daily task id. Empty map = all good.
 * Names are unique across daily tasks and bars: a new or renamed daily task can't take the name
 * of a bar that stays on screen after saving (one not linked to a daily task in the list).
 */
export function dailyErrors(
  dailyTasks: Pick<DailyTask, 'id' | 'title'>[],
  tasks: Pick<Task, 'title' | 'dailyId'>[] = [],
  before: Pick<DailyTask, 'id' | 'title'>[] = [],
): Map<string, DailyFieldError> {
  const errors = new Map<string, DailyFieldError>();
  const ids = new Set(dailyTasks.map((f) => f.id));
  const staying = tasks.filter((t) => !t.dailyId || !ids.has(t.dailyId));
  dailyTasks.forEach((f, i) => {
    const old = before.find((b) => b.id === f.id);
    const renamed = !old || !sameName(old.title, f.title);
    if (!f.title.trim()) errors.set(f.id, 'empty');
    else if (dailyTasks.slice(0, i).some((other) => sameName(other.title, f.title))) errors.set(f.id, 'taken');
    else if (renamed && staying.some((t) => sameName(t.title, f.title))) errors.set(f.id, 'taken');
  });
  return errors;
}
