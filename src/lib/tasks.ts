// Pure task logic. The reactive store in tasks.svelte.ts wraps these.
import { sameDaily, unlink, usedItems } from './dailyTasks';
import { barSize, blockedRects, findFreeSpot, packBars, type BarSpec } from './layout';
import { pickColor } from './palette';
import {
  MAX_ITEMS,
  sameName,
  toSegments,
  TITLE_MAX,
  type DailyTask,
  type NewTaskInput,
  type Point,
  type Rect,
  type Task,
} from './types';

export type CreateError = 'empty' | 'taken' | 'full' | 'room';

/** Why a title can't be used for a new bar, or null if it's fine. */
export function titleError(title: string, tasks: Pick<Task, 'title'>[]): 'empty' | 'taken' | null {
  if (!title.trim()) return 'empty';
  if (tasks.some((t) => sameName(t.title, title))) return 'taken';
  return null;
}

/**
 * Finds a spot for a new bar. Tries a random free spot first. If the
 * screen is too crowded, rearranges every bar into tidy rows to make room; `tasks`
 * then comes back with new positions. Null when even that doesn't fit.
 */
export function placeBar(
  spec: BarSpec,
  area: Rect,
  tasks: Task[],
  rand: () => number = Math.random,
): { spot: Point; tasks: Task[] } | null {
  const size = barSize(spec);
  const spot = findFreeSpot(size, area, blockedRects(area, tasks), rand);
  if (spot) return { spot, tasks };

  const NEW = '\0new';
  const packed = packBars([...tasks.map((t) => ({ id: t.id, ...barSize(t) })), { id: NEW, ...size }], area);
  if (!packed) return null;
  return {
    spot: packed.get(NEW)!,
    tasks: tasks.map((t) => ({ ...t, ...packed.get(t.id)! })),
  };
}

function newTask(
  fields: Pick<Task, 'title' | 'unit' | 'segments' | 'colorIndex' | 'dailyId'>,
  spot: Point,
  id: string,
  now: number,
): Task {
  const task: Task = { id, done: 0, createdAt: now, ...fields, ...spot };
  if (!task.dailyId) delete task.dailyId;
  return task;
}

/**
 * Adds a new bar to `existing`. Returns the new bar and the full list (other bars may
 * have moved to make room), or the reason it can't be added. `dailyTasks` count towards
 * the shared `MAX_ITEMS` limit, and their names are taken too.
 */
export function createTask(
  input: NewTaskInput,
  area: Rect,
  existing: Task[],
  dailyTasks: DailyTask[],
  rand: () => number = Math.random,
  id: string = crypto.randomUUID(),
  now: number = Date.now(),
): { task: Task; tasks: Task[] } | { error: CreateError } {
  const title = input.title.trim().slice(0, TITLE_MAX);
  const nameError = titleError(title, [...existing, ...dailyTasks]);
  if (nameError) return { error: nameError };
  if (usedItems(existing, dailyTasks) >= MAX_ITEMS) return { error: 'full' };

  const segments = toSegments(input.unit, input.amount);
  const placed = placeBar({ title, unit: input.unit, segments }, area, existing, rand);
  if (!placed) return { error: 'room' };

  const task = newTask({ title, unit: input.unit, segments, colorIndex: input.colorIndex }, placed.spot, id, now);
  return { task, tasks: [...placed.tasks, task] };
}

/**
 * Adds an empty bar for `daily`, linked to it, in `colorIndex` (else the daily task's saved color,
 * else a free one). Other bars may move to make room. Null when it doesn't fit.
 */
function addDailyBar(
  daily: DailyTask,
  colorIndex: number | undefined,
  area: Rect,
  tasks: Task[],
  rand: () => number,
  id: string,
  now: number,
): { task: Task; tasks: Task[] } | null {
  const placed = placeBar(daily, area, tasks, rand);
  if (!placed) return null;
  const fields = {
    title: daily.title,
    unit: daily.unit,
    segments: daily.segments,
    colorIndex: colorIndex ?? daily.colorIndex ?? pickColor(placed.tasks, rand),
    dailyId: daily.id,
  };
  const task = newTask(fields, placed.spot, id, now);
  return { task, tasks: [...placed.tasks, task] };
}

/**
 * Brings the daily tasks back for a new day, leaving other bars alone:
 * - a bar linked to a daily task stays where it is, emptied and in the daily task's saved color;
 * - a daily task with no bar gets a new empty one linked to it (other bars may move to make room).
 * Bars in `finishing` (playing the finish animation) aren't touched: they finish and go, so
 * their daily task gets a new bar too. A daily task whose name another bar already uses is
 * skipped. Stops adding when the bar limit or the screen is full.
 */
export function startNewDay(
  tasks: Task[],
  dailyTasks: DailyTask[],
  area: Rect,
  finishing: ReadonlySet<string> = new Set(),
  rand: () => number = Math.random,
  makeId: () => string = () => crypto.randomUUID(),
  now: number = Date.now(),
): { tasks: Task[]; added: string[]; reset: string[] } {
  const reset: string[] = [];
  let board = tasks.map((t) => {
    const daily = dailyTasks.find((d) => d.id === t.dailyId);
    if (!daily || finishing.has(t.id)) return t;
    reset.push(t.id);
    return { ...t, done: 0, colorIndex: daily.colorIndex ?? t.colorIndex };
  });

  const added: string[] = [];
  for (const daily of dailyTasks) {
    const staying = board.filter((t) => !finishing.has(t.id));
    if (staying.some((t) => t.dailyId === daily.id) || titleError(daily.title, staying)) continue;
    if (staying.length >= MAX_ITEMS) break;
    const r = addDailyBar(daily, undefined, area, board, rand, makeId(), now);
    if (!r) break;
    board = r.tasks;
    added.push(r.task.id);
  }
  return { tasks: board, added, reset };
}

/**
 * Puts a daily tasks list saved in Settings on screen:
 * - a bar of a removed daily task stays, as a normal bar;
 * - a bar of an edited daily task (name, type or length) is removed and added again, empty,
 *   in the same color (other bars may move to make room). If it no longer fits, it's gone
 *   until the next New day.
 * Bars in `finishing` (playing the finish animation) aren't touched.
 */
export function applyDailyEdits(
  tasks: Task[],
  before: DailyTask[],
  after: DailyTask[],
  area: Rect,
  finishing: ReadonlySet<string> = new Set(),
  rand: () => number = Math.random,
  makeId: () => string = () => crypto.randomUUID(),
  now: number = Date.now(),
): { tasks: Task[]; added: string[]; removed: string[] } {
  const removed: string[] = [];
  const edited: { daily: DailyTask; colorIndex: number }[] = [];
  let board: Task[] = [];
  for (const t of tasks) {
    const old = before.find((d) => d.id === t.dailyId);
    const daily = after.find((d) => d.id === t.dailyId);
    if (!t.dailyId) board.push(t);
    else if (!daily) board.push(unlink(t));
    else if (finishing.has(t.id) || (old && sameDaily(old, daily))) board.push(t);
    else {
      removed.push(t.id);
      edited.push({ daily, colorIndex: t.colorIndex });
    }
  }

  const added: string[] = [];
  for (const { daily, colorIndex } of edited) {
    const r = addDailyBar(daily, colorIndex, area, board, rand, makeId(), now);
    if (!r) continue;
    board = r.tasks;
    added.push(r.task.id);
  }
  return { tasks: board, added, removed };
}

/** Adds one segment (times) or one minute (hours). `completed` is true when this was the last one. */
export function fillOne(task: Task): { task: Task; completed: boolean } {
  const done = Math.min(task.segments, task.done + 1);
  return { task: { ...task, done }, completed: done === task.segments };
}

/** Takes one segment back from a times bar. */
export function undoOne(task: Task): Task {
  return { ...task, done: Math.max(0, task.done - 1) };
}
