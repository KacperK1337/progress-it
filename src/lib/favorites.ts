// Pure favourites logic. Bars link to a favourite through `task.favoriteId`.
import { MAX_ITEMS, sameName, type Favorite, type Task } from './types';

export function isFavorited(task: Pick<Task, 'favoriteId'>, favorites: Favorite[]): boolean {
  return !!task.favoriteId && favorites.some((f) => f.id === task.favoriteId);
}

/** Places taken in the shared `MAX_ITEMS` limit: every favourite, plus every bar that isn't one. */
export function usedItems(tasks: Pick<Task, 'favoriteId'>[], favorites: Favorite[]): number {
  return favorites.length + tasks.filter((t) => !isFavorited(t, favorites)).length;
}

export function unlink(task: Task): Task {
  if (!task.favoriteId) return task;
  const { favoriteId: _, ...rest } = task;
  return rest;
}

export type ToggleResult = { favorites: Favorite[]; task: Task } | { error: 'full' };

/**
 * The heart button on a bar.
 * - Linked bar: removes its favourite.
 * - A favourite with the same name exists: updates it to match the bar (color too) and links the bar.
 * - Otherwise: adds a new favourite, unless the list is full.
 */
export function toggleFavorite(
  task: Task,
  favorites: Favorite[],
  makeId: () => string = () => crypto.randomUUID(),
): ToggleResult {
  if (isFavorited(task, favorites)) {
    return { favorites: favorites.filter((f) => f.id !== task.favoriteId), task: unlink(task) };
  }
  const fields = { title: task.title.trim(), unit: task.unit, segments: task.segments, colorIndex: task.colorIndex };
  const match = favorites.find((f) => sameName(f.title, task.title));
  if (match) {
    return {
      favorites: favorites.map((f) => (f.id === match.id ? { ...f, ...fields } : f)),
      task: { ...task, favoriteId: match.id },
    };
  }
  if (favorites.length >= MAX_ITEMS) return { error: 'full' };
  const fav: Favorite = { id: makeId(), ...fields };
  return { favorites: [...favorites, fav], task: { ...task, favoriteId: fav.id } };
}

/** Same name, type and length. Color doesn't count: Settings can't change it. */
export function sameFavorite(a: Favorite, b: Favorite): boolean {
  return a.title === b.title && a.unit === b.unit && a.segments === b.segments;
}

/**
 * The shared limit if the settings list goes from `before` to `after`. Bars of removed
 * favourites stay as other bars; bars of edited ones stay linked.
 * - `room`: how many favourites fit next to the other bars;
 * - `full`: no more favourites can be added;
 * - `over`: the save would go past `MAX_ITEMS` and use more places than now (older saves
 *   can already be over the limit).
 */
export function itemsAfterEdit(
  tasks: Task[],
  before: Favorite[],
  after: Favorite[],
): { used: number; room: number; full: boolean; over: boolean } {
  const used = usedItems(tasks, after);
  const room = Math.max(0, MAX_ITEMS - (used - after.length));
  return { used, room, full: after.length >= room, over: used > MAX_ITEMS && used > usedItems(tasks, before) };
}

export type FavoriteFieldError = 'empty' | 'taken';

/**
 * Problems with each favourite's name, by favourite id. Empty map = all good.
 * Names are unique across favourites and bars: a new or renamed favourite can't take the name
 * of a bar that stays on screen after saving (one not linked to a favourite in the list).
 */
export function favoriteErrors(
  favorites: Pick<Favorite, 'id' | 'title'>[],
  tasks: Pick<Task, 'title' | 'favoriteId'>[] = [],
  before: Pick<Favorite, 'id' | 'title'>[] = [],
): Map<string, FavoriteFieldError> {
  const errors = new Map<string, FavoriteFieldError>();
  const ids = new Set(favorites.map((f) => f.id));
  const staying = tasks.filter((t) => !t.favoriteId || !ids.has(t.favoriteId));
  favorites.forEach((f, i) => {
    const old = before.find((b) => b.id === f.id);
    const renamed = !old || !sameName(old.title, f.title);
    if (!f.title.trim()) errors.set(f.id, 'empty');
    else if (favorites.slice(0, i).some((other) => sameName(other.title, f.title))) errors.set(f.id, 'taken');
    else if (renamed && staying.some((t) => sameName(t.title, f.title))) errors.set(f.id, 'taken');
  });
  return errors;
}
