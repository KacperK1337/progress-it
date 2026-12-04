import { describe, expect, it } from 'vitest';
import { barRect, BAR_SPACING, inflate, intersects } from '../layout';
import { applyDailyEdits, createTask, fillOne, placeBar, startNewDay, titleError, undoOne } from '../tasks';
import {
  formatAmount,
  formatDuration,
  formatProgress,
  LIMITS,
  MAX_ITEMS,
  segmentsToAmount,
  toSegments,
  type DailyTask,
  type Rect,
  type Task,
} from '../types';

const AREA: Rect = { x: 0, y: 0, w: 1440, h: 900 };

function make(overrides: Partial<Task> = {}): Task {
  return {
    id: 't',
    title: 'Read book',
    unit: 'hours',
    segments: 4,
    done: 0,
    colorIndex: 0,
    x: 50,
    y: 50,
    createdAt: 0,
    ...overrides,
  };
}

describe('toSegments', () => {
  it('counts minutes for hours', () => {
    expect(toSegments('hours', 0.25)).toBe(15);
    expect(toSegments('hours', 0.75)).toBe(45);
    expect(toSegments('hours', 2.5)).toBe(150);
    expect(toSegments('hours', 4)).toBe(240);
  });

  it('uses one segment per time', () => {
    expect(toSegments('times', 1)).toBe(1);
    expect(toSegments('times', 10)).toBe(10);
  });

  it('clamps out-of-range values', () => {
    expect(toSegments('hours', 0)).toBe(15);
    expect(toSegments('hours', 8)).toBe(240);
    expect(toSegments('times', 99)).toBe(10);
  });
});

/** `n` bars that aren't daily tasks, placed like the app does. */
function board(n: number, area: Rect = AREA): Task[] {
  let tasks: Task[] = [];
  for (let i = 0; i < n; i++) {
    const r = createTask({ title: `Task ${i}`, unit: 'times', amount: 2, colorIndex: 0 }, area, tasks, []);
    if (!('task' in r)) throw new Error(`bar ${i} failed: ${r.error}`);
    tasks = r.tasks;
  }
  return tasks;
}

function noOverlaps(tasks: Task[]) {
  tasks.forEach((t, i) => {
    for (const other of tasks.slice(i + 1)) {
      expect(intersects(inflate(barRect(t), BAR_SPACING), barRect(other))).toBe(false);
    }
  });
}

describe('createTask', () => {
  it('builds a task at a free spot', () => {
    const r = createTask({ title: '  Learn Rust  ', unit: 'hours', amount: 2.5, colorIndex: 3 }, AREA, [], []);
    expect('task' in r && r.task).toMatchObject({
      title: 'Learn Rust',
      unit: 'hours',
      segments: 150,
      done: 0,
      colorIndex: 3,
    });
  });

  it('rejects an empty title', () => {
    expect(createTask({ title: '   ', unit: 'times', amount: 3, colorIndex: 0 }, AREA, [], [])).toEqual({
      error: 'empty',
    });
  });

  it('rejects a name already on screen, ignoring case and spaces', () => {
    const r = createTask(
      { title: ' read BOOK ', unit: 'times', amount: 3, colorIndex: 0 },
      AREA,
      [make({ title: 'Read book' })],
      [],
    );
    expect(r).toEqual({ error: 'taken' });
    expect(titleError('Other', [make({ title: 'Read book' })])).toBeNull();
  });

  it('rejects when there is no room', () => {
    const tiny: Rect = { x: 0, y: 0, w: 200, h: 100 };
    expect(createTask({ title: 'x', unit: 'times', amount: 3, colorIndex: 0 }, tiny, [], [])).toEqual({
      error: 'room',
    });
  });

  it('cuts names to 30 characters', () => {
    const r = createTask({ title: 'x'.repeat(45), unit: 'times', amount: 2, colorIndex: 0 }, AREA, [], []);
    expect('task' in r && r.task.title).toBe('x'.repeat(30));
  });

  it('allows at most 20 bars, rearranging bars when the screen gets crowded', () => {
    let tasks: Task[] = [];
    for (let i = 0; i < MAX_ITEMS; i++) {
      const r = createTask({ title: `Task ${i}`, unit: 'hours', amount: 1 + (i % 4), colorIndex: 0 }, AREA, tasks, []);
      if (!('task' in r)) throw new Error(`bar ${i} failed: ${r.error}`);
      tasks = r.tasks;
    }
    expect(tasks).toHaveLength(MAX_ITEMS);
    noOverlaps(tasks);
    expect(createTask({ title: 'One more', unit: 'times', amount: 1, colorIndex: 0 }, AREA, tasks, [])).toEqual({
      error: 'full',
    });
  });
});

describe('createTask with daily tasks', () => {
  const dailies = (n: number): DailyTask[] =>
    Array.from({ length: n }, (_, i) => ({ id: `d${i}`, title: `Daily ${i}`, unit: 'times', segments: 2 }));
  const input = { title: 'New', unit: 'times', amount: 1, colorIndex: 0 } as const;

  it('shares the limit with daily tasks', () => {
    const bars = board(MAX_ITEMS - 10);
    expect(createTask(input, AREA, bars, dailies(10))).toEqual({ error: 'full' });
    expect('task' in createTask(input, AREA, bars.slice(1), dailies(10))).toBe(true);
  });

  it('rejects the name of a daily task, on screen or not', () => {
    expect(createTask({ ...input, title: ' daily 3 ' }, AREA, [], dailies(5))).toEqual({ error: 'taken' });
  });

  it("counts a daily task's bar on screen once", () => {
    const bars = board(MAX_ITEMS - 1).map((t, i) => (i < 5 ? { ...t, dailyId: `d${i}` } : t));
    // 5 daily tasks (all on screen) + 14 other bars = 19 places.
    expect('task' in createTask(input, AREA, bars, dailies(5))).toBe(true);
    // One more daily task, not on screen, takes the last place.
    expect(createTask(input, AREA, bars, dailies(6))).toEqual({ error: 'full' });
  });
});

describe('placeBar', () => {
  it('moves existing bars when random placement has no room', () => {
    // Two rows of small bars leave no gap wide or tall enough for the longest bar.
    const crowded: Rect = { x: 0, y: 0, w: 1000, h: 330 };
    const blockers = [130, 240].flatMap((y, row) =>
      [30, 360, 690].map((x, i) => make({ id: `b${row}${i}`, unit: 'times', segments: 2, x, y })),
    );
    noOverlaps(blockers);
    const r = placeBar({ title: 'Read book', unit: 'times', segments: 10 }, crowded, blockers, () => 0.5)!;
    expect(r).not.toBeNull();
    expect(r.tasks).not.toEqual(blockers); // bars were moved
    noOverlaps([...r.tasks, make({ id: 'new', unit: 'times', segments: 10, ...r.spot })]);
  });
});

describe('startNewDay', () => {
  it('makes an empty linked bar per daily task with different colors', () => {
    const dailies: DailyTask[] = [
      { id: 'd1', title: 'Gym', unit: 'times', segments: 3 },
      { id: 'd2', title: 'Learn Java', unit: 'hours', segments: 8 },
    ];
    let n = 0;
    const r = startNewDay([], dailies, AREA, new Set(), Math.random, () => `t${n++}`);
    expect(r.tasks.map((t) => [t.title, t.done, t.dailyId])).toEqual([
      ['Gym', 0, 'd1'],
      ['Learn Java', 0, 'd2'],
    ]);
    expect(r.added).toEqual(['t0', 't1']);
    expect(r.reset).toEqual([]);
    expect(r.tasks[0].colorIndex).not.toBe(r.tasks[1].colorIndex);
    noOverlaps(r.tasks);
  });

  it("uses each daily task's saved color", () => {
    const dailies: DailyTask[] = [
      { id: 'd1', title: 'Gym', unit: 'times', segments: 3, colorIndex: 4 },
      { id: 'd2', title: 'Read', unit: 'times', segments: 2, colorIndex: 4 },
      { id: 'd3', title: 'Walk', unit: 'times', segments: 2, colorIndex: 11 },
    ];
    expect(startNewDay([], dailies, AREA).tasks.map((t) => t.colorIndex)).toEqual([4, 4, 11]);
  });

  it('keeps bars that are not daily tasks as they are', () => {
    const other = make({ id: 'a', title: 'Taxes', done: 2, x: 100, y: 300 });
    const r = startNewDay([other], [{ id: 'd1', title: 'Gym', unit: 'times', segments: 3 }], AREA);
    expect(r.tasks[0]).toEqual(other);
    expect(r.tasks.map((t) => t.title)).toEqual(['Taxes', 'Gym']);
    noOverlaps(r.tasks);
  });

  it('empties daily task bars in place instead of adding them again', () => {
    const gym = make({ id: 'a', title: 'Gym', unit: 'times', segments: 3, done: 2, colorIndex: 1, dailyId: 'd1' });
    const dailies: DailyTask[] = [{ id: 'd1', title: 'Gym', unit: 'times', segments: 3, colorIndex: 7 }];
    const r = startNewDay([gym], dailies, AREA);
    expect(r.tasks).toEqual([{ ...gym, done: 0, colorIndex: 7 }]);
    expect(r.reset).toEqual(['a']);
    expect(r.added).toEqual([]);
  });

  it('keeps the bar color when the daily task has none saved', () => {
    const gym = make({ id: 'a', title: 'Gym', done: 1, colorIndex: 3, dailyId: 'd1' });
    const r = startNewDay([gym], [{ id: 'd1', title: 'Gym', unit: 'hours', segments: 4 }], AREA);
    expect(r.tasks[0].colorIndex).toBe(3);
  });

  it('skips a daily task whose name another bar uses, leaving that bar alone', () => {
    const gym = make({ id: 'a', title: 'gym', done: 1 });
    const r = startNewDay([gym], [{ id: 'd1', title: 'Gym', unit: 'times', segments: 3 }], AREA);
    expect(r.tasks).toEqual([gym]);
    expect(r.added).toEqual([]);
  });

  it('lets finishing bars finish and gives their daily task a new bar', () => {
    const gym = make({ id: 'a', title: 'Gym', unit: 'times', segments: 3, done: 3, dailyId: 'd1' });
    const dailies: DailyTask[] = [{ id: 'd1', title: 'Gym', unit: 'times', segments: 3 }];
    const r = startNewDay([gym], dailies, AREA, new Set(['a']), Math.random, () => 'new');
    expect(r.tasks[0]).toEqual(gym);
    expect(r.tasks.map((t) => [t.id, t.done, t.dailyId])).toEqual([
      ['a', 3, 'd1'],
      ['new', 0, 'd1'],
    ]);
    expect(r.reset).toEqual([]);
    expect(r.added).toEqual(['new']);
    noOverlaps(r.tasks);
  });

  it('never goes past the bar limit, even for an old save over the shared limit', () => {
    const dailies: DailyTask[] = [
      { id: 'd1', title: 'Gym', unit: 'times', segments: 1 },
      { id: 'd2', title: 'Read', unit: 'times', segments: 1 },
    ];
    const r = startNewDay(board(MAX_ITEMS - 1), dailies, AREA);
    expect(r.tasks).toHaveLength(MAX_ITEMS);
    expect(r.tasks.at(-1)?.dailyId).toBe('d1');
    expect(r.added).toHaveLength(1);
    noOverlaps(r.tasks);
  });

  it('stops adding when the screen is full', () => {
    const small: Rect = { x: 0, y: 0, w: 1440, h: 300 };
    const others = board(2, small);
    const dailies: DailyTask[] = Array.from({ length: 6 }, (_, i) => ({
      id: `d${i}`,
      title: `Daily ${i}`,
      unit: 'hours',
      segments: 240,
    }));
    const r = startNewDay(others, dailies, small);
    expect(r.added.length).toBeGreaterThan(0);
    expect(r.added.length).toBeLessThan(dailies.length);
    expect(r.tasks).toHaveLength(others.length + r.added.length);
    noOverlaps(r.tasks);
  });
});

describe('applyDailyEdits', () => {
  const gymDaily: DailyTask = { id: 'd1', title: 'Gym', unit: 'times', segments: 3, colorIndex: 2 };
  const readDaily: DailyTask = { id: 'd2', title: 'Read', unit: 'hours', segments: 4 };
  const gym = make({ id: 'a', title: 'Gym', unit: 'times', segments: 3, done: 2, colorIndex: 5, dailyId: 'd1' });
  const read = make({ id: 'b', title: 'Read', done: 1, x: 50, y: 300, dailyId: 'd2' });
  const taxes = make({ id: 'c', title: 'Taxes', done: 1, x: 50, y: 550 });

  it('replaces the bar of an edited daily task with an empty one in the same color', () => {
    const edited: DailyTask = { ...gymDaily, title: 'Running', unit: 'hours', segments: 6 };
    const r = applyDailyEdits(
      [gym, read, taxes],
      [gymDaily, readDaily],
      [edited, readDaily],
      AREA,
      new Set(),
      Math.random,
      () => 'new',
    );
    expect(r.removed).toEqual(['a']);
    expect(r.added).toEqual(['new']);
    expect(r.tasks.map((t) => [t.id, t.title, t.unit, t.segments, t.done, t.colorIndex, t.dailyId])).toEqual([
      ['b', 'Read', 'hours', 4, 1, 0, 'd2'],
      ['c', 'Taxes', 'hours', 4, 1, 0, undefined],
      ['new', 'Running', 'hours', 6, 0, 5, 'd1'],
    ]);
    noOverlaps(r.tasks);
  });

  it('leaves bars of unchanged daily tasks and other bars alone', () => {
    const tasks = [gym, read, taxes];
    const r = applyDailyEdits(
      tasks,
      [gymDaily, readDaily],
      [gymDaily, readDaily, { id: 'd3', title: 'Walk', unit: 'times', segments: 2 }],
      AREA,
    );
    expect(r.tasks).toEqual(tasks);
    expect(r.removed).toEqual([]);
    expect(r.added).toEqual([]);
  });

  it('keeps the bar of a removed daily task as a normal bar', () => {
    const r = applyDailyEdits([gym, read], [gymDaily, readDaily], [readDaily], AREA);
    const { dailyId: _, ...plain } = gym;
    expect(r.tasks).toEqual([plain, read]);
    expect(r.removed).toEqual([]);
  });

  it('leaves finishing bars alone', () => {
    const done = { ...gym, done: 3 };
    const r = applyDailyEdits([done], [gymDaily], [{ ...gymDaily, segments: 5 }], AREA, new Set(['a']));
    expect(r.tasks).toEqual([done]);
    expect(r.removed).toEqual([]);
  });

  it('drops an edited bar that no longer fits', () => {
    const small: Rect = { x: 0, y: 0, w: 1440, h: 300 };
    const others = board(2, small);
    const dailies: DailyTask[] = Array.from({ length: 6 }, (_, i) => ({
      id: `d${i}`,
      title: `Daily ${i}`,
      unit: 'times',
      segments: 1,
    }));
    const linked = startNewDay(others, dailies, small).tasks;
    const longer = dailies.map((d) => ({ ...d, unit: 'hours' as const, segments: 16 }));
    const r = applyDailyEdits(linked, dailies, longer, small);
    expect(r.removed).toHaveLength(6);
    expect(r.added.length).toBeLessThan(6);
    expect(r.tasks).toHaveLength(others.length + r.added.length);
    noOverlaps(r.tasks);
  });
});

describe('fill and undo', () => {
  it('completes exactly on the last segment', () => {
    let task = make({ segments: 3 });
    const results = [1, 2, 3].map(() => {
      const r = fillOne(task);
      task = r.task;
      return r.completed;
    });
    expect(results).toEqual([false, false, true]);
    expect(fillOne(task).task.done).toBe(3);
  });

  it('undo stops at zero', () => {
    expect(undoOne(make({ done: 1 })).done).toBe(0);
    expect(undoOne(make({ done: 0 })).done).toBe(0);
  });
});

describe('formatProgress', () => {
  it('shows hours as hours and minutes and times as whole numbers', () => {
    expect(formatProgress({ unit: 'hours', segments: 90, done: 19 })).toBe('0 h 19 m / 1 h 30 m');
    expect(formatProgress({ unit: 'hours', segments: 240, done: 0 })).toBe('0 h 00 m / 4 h 00 m');
    expect(formatProgress({ unit: 'hours', segments: 240, done: 240 })).toBe('4 h 00 m / 4 h 00 m');
    expect(formatProgress({ unit: 'times', segments: 10, done: 3 })).toBe('3 / 10 ×');
  });
});

describe('formatDuration', () => {
  it('splits minutes into hours and two-digit minutes', () => {
    expect(formatDuration(0)).toBe('0 h 00 m');
    expect(formatDuration(5)).toBe('0 h 05 m');
    expect(formatDuration(59)).toBe('0 h 59 m');
    expect(formatDuration(60)).toBe('1 h 00 m');
    expect(formatDuration(95)).toBe('1 h 35 m');
    expect(formatDuration(479)).toBe('7 h 59 m');
  });

  it('is the same length for every minute of the longest bar, so bars never resize', () => {
    for (let m = 0; m <= 240; m++) expect(formatDuration(m)).toHaveLength('0 h 00 m'.length);
  });
});

describe('formatAmount', () => {
  it('shows hours as short hours and minutes', () => {
    expect(formatAmount('hours', 0.25)).toBe('15 m');
    expect(formatAmount('hours', 0.75)).toBe('45 m');
    expect(formatAmount('hours', 1)).toBe('1 h');
    expect(formatAmount('hours', 1.25)).toBe('1 h 15 m');
    expect(formatAmount('hours', 4)).toBe('4 h');
    expect(formatAmount('times', 3)).toBe('3 ×');
  });

  it('starts new hours tasks at 45 m', () => {
    expect(formatAmount('hours', LIMITS.hours.initial)).toBe('45 m');
  });
});

describe('segmentsToAmount', () => {
  it('turns minutes back into hours', () => {
    expect(segmentsToAmount('hours', 150)).toBe(2.5);
    expect(segmentsToAmount('times', 3)).toBe(3);
  });
});
