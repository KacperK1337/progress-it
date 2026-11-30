// Pure task logic. The reactive store in tasks.svelte.ts wraps these.
import { sameFavorite, unlink, usedItems } from './favorites';
import { barSize, blockedRects, findFreeSpot, packBars, type BarSpec } from './layout';
import { pickColor } from './palette';
import {
  MAX_ITEMS,
  sameName,
  toSegments,
  TITLE_MAX,
  type Favorite,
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
  fields: Pick<Task, 'title' | 'unit' | 'segments' | 'colorIndex' | 'favoriteId'>,
  spot: Point,
  id: string,
  now: number,
): Task {
  const task: Task = { id, done: 0, createdAt: now, ...fields, ...spot };
  if (!task.favoriteId) delete task.favoriteId;
  return task;
}

/**
 * Adds a new bar to `existing`. Returns the new bar and the full list (other bars may
 * have moved to make room), or the reason it can't be added. `favorites` count towards
 * the shared `MAX_ITEMS` limit, and their names are taken too.
 */
export function createTask(
  input: NewTaskInput,
  area: Rect,
  existing: Task[],
  favorites: Favorite[],
  rand: () => number = Math.random,
  id: string = crypto.randomUUID(),
  now: number = Date.now(),
): { task: Task; tasks: Task[] } | { error: CreateError } {
  const title = input.title.trim().slice(0, TITLE_MAX);
  const nameError = titleError(title, [...existing, ...favorites]);
  if (nameError) return { error: nameError };
  if (usedItems(existing, favorites) >= MAX_ITEMS) return { error: 'full' };

  const segments = toSegments(input.unit, input.amount);
  const placed = placeBar({ title, unit: input.unit, segments }, area, existing, rand);
  if (!placed) return { error: 'room' };

  const task = newTask({ title, unit: input.unit, segments, colorIndex: input.colorIndex }, placed.spot, id, now);
  return { task, tasks: [...placed.tasks, task] };
}

/**
 * Adds an empty bar for `fav`, linked to it, in `colorIndex` (else the favourite's saved color,
 * else a free one). Other bars may move to make room. Null when it doesn't fit.
 */
function addFavoriteBar(
  fav: Favorite,
  colorIndex: number | undefined,
  area: Rect,
  tasks: Task[],
  rand: () => number,
  id: string,
  now: number,
): { task: Task; tasks: Task[] } | null {
  const placed = placeBar(fav, area, tasks, rand);
  if (!placed) return null;
  const fields = {
    title: fav.title,
    unit: fav.unit,
    segments: fav.segments,
    colorIndex: colorIndex ?? fav.colorIndex ?? pickColor(placed.tasks, rand),
    favoriteId: fav.id,
  };
  const task = newTask(fields, placed.spot, id, now);
  return { task, tasks: [...placed.tasks, task] };
}

/**
 * Brings the favourites back for a new day, leaving other bars alone:
 * - a bar linked to a favourite stays where it is, emptied and in the favourite's saved color;
 * - a favourite with no bar gets a new empty one linked to it (other bars may move to make room).
 * Bars in `finishing` (playing the finish animation) aren't touched: they finish and go, so
 * their favourite gets a new bar too. A favourite whose name another bar already uses is
 * skipped. Stops adding when the bar limit or the screen is full.
 */
export function restoreFavorites(
  tasks: Task[],
  favorites: Favorite[],
  area: Rect,
  finishing: ReadonlySet<string> = new Set(),
  rand: () => number = Math.random,
  makeId: () => string = () => crypto.randomUUID(),
  now: number = Date.now(),
): { tasks: Task[]; added: string[]; reset: string[] } {
  const reset: string[] = [];
  let board = tasks.map((t) => {
    const fav = favorites.find((f) => f.id === t.favoriteId);
    if (!fav || finishing.has(t.id)) return t;
    reset.push(t.id);
    return { ...t, done: 0, colorIndex: fav.colorIndex ?? t.colorIndex };
  });

  const added: string[] = [];
  for (const fav of favorites) {
    const staying = board.filter((t) => !finishing.has(t.id));
    if (staying.some((t) => t.favoriteId === fav.id) || titleError(fav.title, staying)) continue;
    if (staying.length >= MAX_ITEMS) break;
    const r = addFavoriteBar(fav, undefined, area, board, rand, makeId(), now);
    if (!r) break;
    board = r.tasks;
    added.push(r.task.id);
  }
  return { tasks: board, added, reset };
}

/**
 * Puts a favourites list saved in Settings on screen:
 * - a bar of a removed favourite stays, as a normal bar;
 * - a bar of an edited favourite (name, type or length) is removed and added again, empty,
 *   in the same color (other bars may move to make room). If it no longer fits, it's gone
 *   until the next Restore favourites.
 * Bars in `finishing` (playing the finish animation) aren't touched.
 */
export function applyFavoriteEdits(
  tasks: Task[],
  before: Favorite[],
  after: Favorite[],
  area: Rect,
  finishing: ReadonlySet<string> = new Set(),
  rand: () => number = Math.random,
  makeId: () => string = () => crypto.randomUUID(),
  now: number = Date.now(),
): { tasks: Task[]; added: string[]; removed: string[] } {
  const removed: string[] = [];
  const edited: { fav: Favorite; colorIndex: number }[] = [];
  let board: Task[] = [];
  for (const t of tasks) {
    const old = before.find((f) => f.id === t.favoriteId);
    const fav = after.find((f) => f.id === t.favoriteId);
    if (!t.favoriteId) board.push(t);
    else if (!fav) board.push(unlink(t));
    else if (finishing.has(t.id) || (old && sameFavorite(old, fav))) board.push(t);
    else {
      removed.push(t.id);
      edited.push({ fav, colorIndex: t.colorIndex });
    }
  }

  const added: string[] = [];
  for (const { fav, colorIndex } of edited) {
    const r = addFavoriteBar(fav, colorIndex, area, board, rand, makeId(), now);
    if (!r) continue;
    board = r.tasks;
    added.push(r.task.id);
  }
  return { tasks: board, added, removed };
}

/** Lights one more segment. `completed` is true when this was the last one. */
export function fillOne(task: Task): { task: Task; completed: boolean } {
  const done = Math.min(task.segments, task.done + 1);
  return { task: { ...task, done }, completed: done === task.segments };
}

export function undoOne(task: Task): Task {
  return { ...task, done: Math.max(0, task.done - 1) };
}
