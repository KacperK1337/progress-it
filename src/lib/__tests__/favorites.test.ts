import { describe, expect, it } from 'vitest';
import { favoriteErrors, isFavorited, itemsAfterEdit, toggleFavorite, usedItems } from '../favorites';
import { MAX_ITEMS, type Favorite, type Task } from '../types';

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Learn Java',
    unit: 'hours',
    segments: 8,
    done: 2,
    colorIndex: 0,
    x: 0,
    y: 0,
    createdAt: 0,
    ...overrides,
  };
}

const fav = (id: string, title: string, segments = 4): Favorite => ({ id, title, unit: 'hours', segments });

describe('toggleFavorite', () => {
  it('adds a new favourite and links the bar', () => {
    const r = toggleFavorite(task({ colorIndex: 7 }), [], () => 'f1');
    expect(r).toEqual({
      favorites: [{ id: 'f1', title: 'Learn Java', unit: 'hours', segments: 8, colorIndex: 7 }],
      task: task({ colorIndex: 7, favoriteId: 'f1' }),
    });
  });

  it('removes the favourite when the bar is already linked', () => {
    const r = toggleFavorite(task({ favoriteId: 'f1' }), [fav('f1', 'Learn Java', 8), fav('f2', 'Gym')]);
    expect('favorites' in r && r.favorites.map((f) => f.id)).toEqual(['f2']);
    expect('task' in r && r.task.favoriteId).toBeUndefined();
  });

  it('updates a favourite with the same name to match the bar, color included', () => {
    const r = toggleFavorite(task({ title: 'learn java ', colorIndex: 9 }), [
      { ...fav('f1', 'Learn Java', 2), colorIndex: 1 },
    ]);
    expect(r).toEqual({
      favorites: [{ id: 'f1', title: 'learn java', unit: 'hours', segments: 8, colorIndex: 9 }],
      task: task({ title: 'learn java ', colorIndex: 9, favoriteId: 'f1' }),
    });
  });

  it('refuses a new favourite when the list is full', () => {
    const full = Array.from({ length: MAX_ITEMS }, (_, i) => fav(`f${i}`, `Fav ${i}`));
    expect(toggleFavorite(task(), full)).toEqual({ error: 'full' });
    // Updating an existing one still works when full.
    expect('favorites' in toggleFavorite(task({ title: 'Fav 3' }), full)).toBe(true);
  });

  it('treats a link to a deleted favourite as not favourited', () => {
    expect(isFavorited(task({ favoriteId: 'gone' }), [fav('f1', 'Gym')])).toBe(false);
  });
});

describe('usedItems', () => {
  it('counts every favourite once, on screen or not, plus every other bar', () => {
    const favs = [fav('f1', 'Gym'), fav('f2', 'Read')];
    const tasks = [
      task({ id: 'a', favoriteId: 'f1' }),
      task({ id: 'b', title: 'Taxes' }),
      task({ id: 'c', title: 'Walk', favoriteId: 'gone' }),
    ];
    expect(usedItems(tasks, favs)).toBe(4);
    expect(usedItems([], favs)).toBe(2);
    expect(usedItems(tasks, [])).toBe(3);
  });
});

describe('itemsAfterEdit', () => {
  const others = (n: number) => Array.from({ length: n }, (_, i) => task({ id: `b${i}`, title: `Task ${i}` }));

  it('lets a favourite on screen be edited at the limit', () => {
    const before = [fav('f1', 'Gym')];
    const tasks = [task({ id: 'a', title: 'Gym', segments: 4, favoriteId: 'f1' }), ...others(MAX_ITEMS - 1)];
    const atLimit = { used: MAX_ITEMS, room: 1, full: true, over: false };
    expect(itemsAfterEdit(tasks, before, before)).toEqual(atLimit);
    expect(itemsAfterEdit(tasks, before, [fav('f1', 'Running', 6)])).toEqual(atLimit);
  });

  it('counts the bar of a removed favourite as another bar', () => {
    const before = [fav('f1', 'Gym'), fav('f2', 'Read')];
    const tasks = [task({ id: 'a', title: 'Gym', favoriteId: 'f1' })];
    expect(itemsAfterEdit(tasks, before, [fav('f2', 'Read')]).used).toBe(2);
  });

  it('makes room for as many favourites as the other bars leave', () => {
    expect(itemsAfterEdit([], [], [])).toMatchObject({ room: MAX_ITEMS, full: false });
    expect(itemsAfterEdit(others(5), [], [fav('f1', 'Gym')])).toMatchObject({ room: MAX_ITEMS - 5, full: false });
    const nine = Array.from({ length: 9 }, (_, i) => fav(`f${i}`, `Fav ${i}`));
    expect(itemsAfterEdit(others(MAX_ITEMS - 10), [], nine)).toMatchObject({ room: 10, full: false });
    expect(itemsAfterEdit(others(MAX_ITEMS - 10), [], [...nine, fav('f9', 'Fav 9')])).toMatchObject({
      room: 10,
      full: true,
    });
    expect(itemsAfterEdit(others(MAX_ITEMS + 2), [], [])).toMatchObject({ room: 0, full: true });
  });

  it('allows going up to the limit, not past it', () => {
    const tasks = others(MAX_ITEMS - 2);
    expect(itemsAfterEdit(tasks, [], [fav('f1', 'Gym'), fav('f2', 'Read')]).over).toBe(false);
    expect(itemsAfterEdit(tasks, [], [fav('f1', 'Gym'), fav('f2', 'Read'), fav('f3', 'Walk')]).over).toBe(true);
  });

  it('lets an old save that is already over the limit shrink', () => {
    const before = [fav('f1', 'Gym'), fav('f2', 'Read')];
    const tasks = others(MAX_ITEMS);
    expect(itemsAfterEdit(tasks, before, [fav('f1', 'Gym')])).toMatchObject({ used: MAX_ITEMS + 1, over: false });
    expect(itemsAfterEdit(tasks, before, [...before, fav('f3', 'Walk')]).over).toBe(true);
  });
});

describe('favoriteErrors', () => {
  it('flags empty and duplicate names', () => {
    const errors = favoriteErrors([fav('1', 'Gym'), fav('2', ' '), fav('3', 'GYM '), fav('4', 'Read')]);
    expect([...errors]).toEqual([
      ['2', 'empty'],
      ['3', 'taken'],
    ]);
  });

  it('flags a new or renamed favourite that takes the name of a bar staying on screen', () => {
    const before = [fav('f1', 'Gym'), fav('f2', 'Read')];
    const tasks = [
      task({ id: 'a', title: 'Taxes' }),
      task({ id: 'b', title: 'Gym', favoriteId: 'f1' }),
      task({ id: 'c', title: 'Walk', favoriteId: 'gone' }),
    ];
    const after = [fav('f1', 'Gym'), fav('f2', ' taxes'), fav('f3', 'Walk')];
    expect([...favoriteErrors(after, tasks, before)]).toEqual([
      ['f2', 'taken'],
      ['f3', 'taken'],
    ]);
  });

  it("frees the name of an edited favourite's bar, which gets replaced", () => {
    const before = [fav('f1', 'Gym'), fav('f2', 'Read')];
    const tasks = [task({ id: 'b', title: 'Gym', favoriteId: 'f1' })];
    expect(favoriteErrors([fav('f1', 'Running'), fav('f2', 'Gym')], tasks, before).size).toBe(0);
  });

  it('keeps the name of a removed favourite taken, since its bar stays', () => {
    const before = [fav('f1', 'Gym')];
    const tasks = [task({ id: 'b', title: 'Gym', favoriteId: 'f1' })];
    expect([...favoriteErrors([fav('f2', 'Gym')], tasks, before)]).toEqual([['f2', 'taken']]);
  });

  it('does not flag an untouched favourite that an older save left sharing a name with a bar', () => {
    const before = [fav('f1', 'Gym')];
    expect(favoriteErrors(before, [task({ id: 'b', title: 'Gym' })], before).size).toBe(0);
  });
});
