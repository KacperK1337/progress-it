import { describe, expect, it } from 'vitest';
import { dailyErrors, isDaily, itemsAfterEdit, toggleDaily, usedItems } from '../dailyTasks';
import { MAX_ITEMS, type DailyTask, type Task } from '../types';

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

const daily = (id: string, title: string, segments = 4): DailyTask => ({ id, title, unit: 'hours', segments });

describe('toggleDaily', () => {
  it('adds a new daily task and links the bar', () => {
    const r = toggleDaily(task({ colorIndex: 7 }), [], () => 'd1');
    expect(r).toEqual({
      dailyTasks: [{ id: 'd1', title: 'Learn Java', unit: 'hours', segments: 8, colorIndex: 7 }],
      task: task({ colorIndex: 7, dailyId: 'd1' }),
    });
  });

  it('removes the daily task when the bar is already linked', () => {
    const r = toggleDaily(task({ dailyId: 'd1' }), [daily('d1', 'Learn Java', 8), daily('d2', 'Gym')]);
    expect('dailyTasks' in r && r.dailyTasks.map((d) => d.id)).toEqual(['d2']);
    expect('task' in r && r.task.dailyId).toBeUndefined();
  });

  it('updates a daily task with the same name to match the bar, color included', () => {
    const r = toggleDaily(task({ title: 'learn java ', colorIndex: 9 }), [
      { ...daily('d1', 'Learn Java', 2), colorIndex: 1 },
    ]);
    expect(r).toEqual({
      dailyTasks: [{ id: 'd1', title: 'learn java', unit: 'hours', segments: 8, colorIndex: 9 }],
      task: task({ title: 'learn java ', colorIndex: 9, dailyId: 'd1' }),
    });
  });

  it('refuses a new daily task when the list is full', () => {
    const full = Array.from({ length: MAX_ITEMS }, (_, i) => daily(`d${i}`, `Daily ${i}`));
    expect(toggleDaily(task(), full)).toEqual({ error: 'full' });
    // Updating an existing one still works when full.
    expect('dailyTasks' in toggleDaily(task({ title: 'Daily 3' }), full)).toBe(true);
  });

  it('treats a link to a deleted daily task as not daily', () => {
    expect(isDaily(task({ dailyId: 'gone' }), [daily('d1', 'Gym')])).toBe(false);
  });
});

describe('usedItems', () => {
  it('counts every daily task once, on screen or not, plus every other bar', () => {
    const dailies = [daily('d1', 'Gym'), daily('d2', 'Read')];
    const tasks = [
      task({ id: 'a', dailyId: 'd1' }),
      task({ id: 'b', title: 'Taxes' }),
      task({ id: 'c', title: 'Walk', dailyId: 'gone' }),
    ];
    expect(usedItems(tasks, dailies)).toBe(4);
    expect(usedItems([], dailies)).toBe(2);
    expect(usedItems(tasks, [])).toBe(3);
  });
});

describe('itemsAfterEdit', () => {
  const others = (n: number) => Array.from({ length: n }, (_, i) => task({ id: `b${i}`, title: `Task ${i}` }));

  it('lets a daily task on screen be edited at the limit', () => {
    const before = [daily('d1', 'Gym')];
    const tasks = [task({ id: 'a', title: 'Gym', segments: 4, dailyId: 'd1' }), ...others(MAX_ITEMS - 1)];
    const atLimit = { used: MAX_ITEMS, room: 1, full: true, over: false };
    expect(itemsAfterEdit(tasks, before, before)).toEqual(atLimit);
    expect(itemsAfterEdit(tasks, before, [daily('d1', 'Running', 6)])).toEqual(atLimit);
  });

  it('counts the bar of a removed daily task as another bar', () => {
    const before = [daily('d1', 'Gym'), daily('d2', 'Read')];
    const tasks = [task({ id: 'a', title: 'Gym', dailyId: 'd1' })];
    expect(itemsAfterEdit(tasks, before, [daily('d2', 'Read')]).used).toBe(2);
  });

  it('makes room for as many daily tasks as the other bars leave', () => {
    expect(itemsAfterEdit([], [], [])).toMatchObject({ room: MAX_ITEMS, full: false });
    expect(itemsAfterEdit(others(5), [], [daily('d1', 'Gym')])).toMatchObject({ room: MAX_ITEMS - 5, full: false });
    const nine = Array.from({ length: 9 }, (_, i) => daily(`d${i}`, `Daily ${i}`));
    expect(itemsAfterEdit(others(MAX_ITEMS - 10), [], nine)).toMatchObject({ room: 10, full: false });
    expect(itemsAfterEdit(others(MAX_ITEMS - 10), [], [...nine, daily('d9', 'Daily 9')])).toMatchObject({
      room: 10,
      full: true,
    });
    expect(itemsAfterEdit(others(MAX_ITEMS + 2), [], [])).toMatchObject({ room: 0, full: true });
  });

  it('allows going up to the limit, not past it', () => {
    const tasks = others(MAX_ITEMS - 2);
    expect(itemsAfterEdit(tasks, [], [daily('d1', 'Gym'), daily('d2', 'Read')]).over).toBe(false);
    expect(itemsAfterEdit(tasks, [], [daily('d1', 'Gym'), daily('d2', 'Read'), daily('d3', 'Walk')]).over).toBe(true);
  });

  it('lets an old save that is already over the limit shrink', () => {
    const before = [daily('d1', 'Gym'), daily('d2', 'Read')];
    const tasks = others(MAX_ITEMS);
    expect(itemsAfterEdit(tasks, before, [daily('d1', 'Gym')])).toMatchObject({ used: MAX_ITEMS + 1, over: false });
    expect(itemsAfterEdit(tasks, before, [...before, daily('d3', 'Walk')]).over).toBe(true);
  });
});

describe('dailyErrors', () => {
  it('flags empty and duplicate names', () => {
    const errors = dailyErrors([daily('1', 'Gym'), daily('2', ' '), daily('3', 'GYM '), daily('4', 'Read')]);
    expect([...errors]).toEqual([
      ['2', 'empty'],
      ['3', 'taken'],
    ]);
  });

  it('flags a new or renamed daily task that takes the name of a bar staying on screen', () => {
    const before = [daily('d1', 'Gym'), daily('d2', 'Read')];
    const tasks = [
      task({ id: 'a', title: 'Taxes' }),
      task({ id: 'b', title: 'Gym', dailyId: 'd1' }),
      task({ id: 'c', title: 'Walk', dailyId: 'gone' }),
    ];
    const after = [daily('d1', 'Gym'), daily('d2', ' taxes'), daily('d3', 'Walk')];
    expect([...dailyErrors(after, tasks, before)]).toEqual([
      ['d2', 'taken'],
      ['d3', 'taken'],
    ]);
  });

  it("frees the name of an edited daily task's bar, which gets replaced", () => {
    const before = [daily('d1', 'Gym'), daily('d2', 'Read')];
    const tasks = [task({ id: 'b', title: 'Gym', dailyId: 'd1' })];
    expect(dailyErrors([daily('d1', 'Running'), daily('d2', 'Gym')], tasks, before).size).toBe(0);
  });

  it('keeps the name of a removed daily task taken, since its bar stays', () => {
    const before = [daily('d1', 'Gym')];
    const tasks = [task({ id: 'b', title: 'Gym', dailyId: 'd1' })];
    expect([...dailyErrors([daily('d2', 'Gym')], tasks, before)]).toEqual([['d2', 'taken']]);
  });

  it('does not flag an untouched daily task that an older save left sharing a name with a bar', () => {
    const before = [daily('d1', 'Gym')];
    expect(dailyErrors(before, [task({ id: 'b', title: 'Gym' })], before).size).toBe(0);
  });
});
