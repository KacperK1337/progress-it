import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TaskStore } from '../tasks.svelte';
import { MAX_ITEMS, TITLE_MAX, type SaveFile, type Task } from '../types';
import { MINUTE_MS } from '../work';

const loadTasks = vi.fn<() => Promise<SaveFile>>();
const saveTasks = vi.fn<(data: SaveFile) => Promise<void>>();

vi.mock('../ipc', () => ({
  inTauri: false,
  ipc: {
    loadTasks: () => loadTasks(),
    saveTasks: (data: SaveFile) => saveTasks(data),
  },
}));

const AREA = { x: 0, y: 0, w: 1440, h: 900 };
const SAVE_DELAY_MS = 300;

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1',
    title: 'Read book',
    unit: 'hours',
    segments: 4,
    done: 0,
    colorIndex: 0,
    x: 100,
    y: 300,
    createdAt: 0,
    ...overrides,
  };
}

const save = (tasks: Task[] = [], dailyTasks: SaveFile['dailyTasks'] = []): SaveFile => ({
  version: 2,
  tasks,
  dailyTasks,
});

const find = (store: TaskStore, id: string) => store.tasks.find((t) => t.id === id);

let store: TaskStore;

beforeEach(() => {
  vi.useFakeTimers();
  // A dev override of the minute length must not leak into the tests.
  vi.stubEnv('VITE_MINUTE_MS', '');
  loadTasks.mockReset().mockResolvedValue(save());
  saveTasks.mockReset().mockResolvedValue(undefined);
  store = new TaskStore();
});

afterEach(() => {
  store.stopWork();
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('load', () => {
  it('drops finished bars, cuts long names and caps the list', async () => {
    const many = Array.from({ length: MAX_ITEMS + 3 }, (_, i) => task({ id: `t${i}`, title: `Task ${i}` }));
    loadTasks.mockResolvedValue(
      save([task({ id: 'done', done: 4 }), task({ id: 'long', title: 'x'.repeat(45) }), ...many]),
    );

    await store.load(AREA);

    expect(find(store, 'done')).toBeUndefined();
    expect(find(store, 'long')?.title).toBe('x'.repeat(TITLE_MAX));
    expect(store.tasks).toHaveLength(MAX_ITEMS);
  });

  it('keeps the bars of a save without daily tasks', async () => {
    loadTasks.mockResolvedValue({ version: 1, tasks: [task()] } as unknown as SaveFile);
    await store.load(AREA);
    expect(store.dailyTasks).toEqual([]);
    expect(store.tasks).toHaveLength(1);
  });
});

describe('saving', () => {
  it('writes once after a burst of changes, leaving finished bars out', async () => {
    loadTasks.mockResolvedValue(save([task({ id: 'a', segments: 2 }), task({ id: 'b', title: 'Gym', segments: 2 })]));
    await store.load(AREA);
    saveTasks.mockClear();

    store.fill('a');
    store.fill('a'); // 'a' is now finished
    store.fill('b');
    expect(saveTasks).not.toHaveBeenCalled();

    vi.advanceTimersByTime(SAVE_DELAY_MS);
    expect(saveTasks).toHaveBeenCalledTimes(1);
    expect(saveTasks.mock.calls[0][0].tasks.map((t) => t.id)).toEqual(['b']);
  });
});

describe('working on hours bars', () => {
  beforeEach(async () => {
    loadTasks.mockResolvedValue(
      save([
        task({ id: 'h', segments: 3 }),
        task({ id: 'h2', title: 'Gym' }),
        task({ id: 'x', title: 'Walk', unit: 'times' }),
      ]),
    );
    await store.load(AREA);
  });

  it('adds one minute at a time and keeps going', () => {
    store.startWork('h');
    expect(store.working?.id).toBe('h');
    expect(find(store, 'h')?.done).toBe(0);

    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h')?.done).toBe(1);
    expect(store.working?.id).toBe('h');

    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h')?.done).toBe(2);
  });

  it('saves the progress after each minute', () => {
    store.startWork('h');
    vi.advanceTimersByTime(MINUTE_MS + SAVE_DELAY_MS);
    const saved = saveTasks.mock.calls.at(-1)?.[0].tasks.find((t) => t.id === 'h');
    expect(saved?.done).toBe(1);
  });

  it('stops on the minute that finishes the bar', () => {
    store.startWork('h');
    vi.advanceTimersByTime(3 * MINUTE_MS);

    expect(store.working).toBeNull();
    expect(store.celebrating.has('h')).toBe(true);
    expect(find(store, 'h')?.done).toBe(3);

    // No further minutes are added once work stopped.
    vi.advanceTimersByTime(5 * MINUTE_MS);
    expect(find(store, 'h')?.done).toBe(3);
  });

  it('keeps every full minute and drops only the one in progress when work is stopped', () => {
    store.startWork('h');
    vi.advanceTimersByTime(MINUTE_MS + MINUTE_MS / 2);
    store.stopWork();
    expect(find(store, 'h')?.done).toBe(1);

    vi.advanceTimersByTime(5 * MINUTE_MS);
    expect(find(store, 'h')?.done).toBe(1);
    expect(store.working).toBeNull();
  });

  it('starts a fresh minute when work is started again', () => {
    store.startWork('h');
    vi.advanceTimersByTime(MINUTE_MS - 1);
    store.stopWork();
    store.startWork('h');

    vi.advanceTimersByTime(MINUTE_MS - 1);
    expect(find(store, 'h')?.done).toBe(0);
    vi.advanceTimersByTime(1);
    expect(find(store, 'h')?.done).toBe(1);
  });

  it('adds the minutes a late timer missed, so the time does not drift', () => {
    store.startWork('h2');
    // The clock moves 2 minutes on while the timer is held back (as in a hidden window).
    vi.setSystemTime(Date.now() + 2 * MINUTE_MS);
    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h2')?.done).toBe(3);

    // The next minute is on the original grid.
    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h2')?.done).toBe(4);
  });

  it('stops on the bar being full when a late timer catches up', () => {
    store.startWork('h');
    vi.setSystemTime(Date.now() + 4 * MINUTE_MS);
    vi.advanceTimersByTime(MINUTE_MS);

    expect(find(store, 'h')?.done).toBe(3);
    expect(store.working).toBeNull();
    expect(store.celebrating.has('h')).toBe(true);
  });

  it('does not count the time the computer slept', () => {
    store.startWork('h2');
    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h2')?.done).toBe(1);

    vi.setSystemTime(Date.now() + 60 * MINUTE_MS);
    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h2')?.done).toBe(1);
    expect(store.working?.id).toBe('h2');

    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h2')?.done).toBe(2);
  });

  it('works on one bar at a time, and only on hours bars', () => {
    store.startWork('h');
    store.startWork('h2');
    expect(store.working?.id).toBe('h');

    store.stopWork();
    store.startWork('x');
    expect(store.working).toBeNull();
  });

  it('stops working when the bar being worked on is removed', () => {
    store.startWork('h');
    store.remove('h');

    expect(store.working).toBeNull();
    vi.advanceTimersByTime(5 * MINUTE_MS);
    expect(find(store, 'h')).toBeUndefined();
  });

  it('stops working when the board is cleared', () => {
    store.startWork('h');
    store.clearAll();

    expect(store.working).toBeNull();
    expect(store.tasks).toEqual([]);
  });
});

describe('fill and undo', () => {
  beforeEach(async () => {
    loadTasks.mockResolvedValue(
      save([task({ id: 'a', unit: 'times', segments: 2 }), task({ id: 'h', title: 'Read', segments: 90, done: 10 })]),
    );
    await store.load(AREA);
  });

  it('reports completion on the last segment and locks the bar after it', () => {
    expect(store.fill('a')).toBe(false);
    expect(store.fill('a')).toBe(true);
    expect(store.celebrating.has('a')).toBe(true);

    // A celebrating bar takes no more clicks.
    expect(store.fill('a')).toBe(false);
    store.undo('a');
    expect(find(store, 'a')?.done).toBe(2);
  });

  it('ignores unknown ids', () => {
    expect(store.fill('nope')).toBe(false);
    expect(() => store.undo('nope')).not.toThrow();
  });

  it('undo takes one segment back from a times bar and stops at zero', () => {
    store.fill('a');
    store.undo('a');
    expect(find(store, 'a')?.done).toBe(0);
    store.undo('a');
    expect(find(store, 'a')?.done).toBe(0);
  });

  it('hours bars have no undo', () => {
    store.undo('h');
    expect(find(store, 'h')?.done).toBe(10);
  });
});

describe('daily tasks', () => {
  it('brings back a bar per daily task, in its saved color', async () => {
    loadTasks.mockResolvedValue(
      save(
        [],
        [
          { id: 'd1', title: 'Gym', unit: 'times', segments: 3 },
          { id: 'd2', title: 'Read', unit: 'hours', segments: 4, colorIndex: 5 },
        ],
      ),
    );
    await store.load(AREA);

    const { placed, total } = store.startNewDay(AREA);
    expect([placed, total]).toEqual([2, 2]);
    expect(store.tasks.map((t) => [t.title, t.done, t.dailyId])).toEqual([
      ['Gym', 0, 'd1'],
      ['Read', 0, 'd2'],
    ]);
    expect(store.tasks[1].colorIndex).toBe(5);
  });

  it('keeps other bars, empties daily task bars in place and only flies in new ones', async () => {
    loadTasks.mockResolvedValue(
      save(
        [
          task({ id: 'a', title: 'Taxes', done: 2 }),
          task({ id: 'b', title: 'Gym', unit: 'times', segments: 3, done: 1, y: 500, dailyId: 'd1' }),
        ],
        [
          { id: 'd1', title: 'Gym', unit: 'times', segments: 3 },
          { id: 'd2', title: 'Read', unit: 'hours', segments: 4 },
        ],
      ),
    );
    await store.load(AREA);
    const spots = store.tasks.map((t) => [t.id, t.x, t.y]);

    const { placed, total } = store.startNewDay(AREA);
    expect([placed, total]).toEqual([2, 2]);
    expect(store.tasks.map((t) => [t.title, t.done, t.dailyId])).toEqual([
      ['Taxes', 2, undefined],
      ['Gym', 0, 'd1'],
      ['Read', 0, 'd2'],
    ]);
    expect(store.tasks.slice(0, 2).map((t) => [t.id, t.x, t.y])).toEqual(spots);
    expect([...store.fresh]).toEqual([store.tasks[2].id]);
  });

  it('keeps working on a bar that is not a daily task', async () => {
    loadTasks.mockResolvedValue(save([task({ id: 'h' })], [{ id: 'd1', title: 'Gym', unit: 'times', segments: 3 }]));
    await store.load(AREA);
    store.startWork('h');

    store.startNewDay(AREA);
    expect(store.working?.id).toBe('h');
    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h')?.done).toBe(1);
  });

  it('stops working on a daily task bar it empties', async () => {
    loadTasks.mockResolvedValue(
      save([task({ id: 'h', title: 'Gym', dailyId: 'd1' })], [{ id: 'd1', title: 'Gym', unit: 'hours', segments: 4 }]),
    );
    await store.load(AREA);
    store.startWork('h');

    store.startNewDay(AREA);
    expect(store.working).toBeNull();
    vi.advanceTimersByTime(MINUTE_MS);
    expect(find(store, 'h')?.done).toBe(0);
  });

  it('lets a finishing daily task bar finish', async () => {
    loadTasks.mockResolvedValue(
      save(
        [task({ id: 'a', title: 'Gym', unit: 'times', segments: 3, done: 2, dailyId: 'd1' })],
        [{ id: 'd1', title: 'Gym', unit: 'times', segments: 3 }],
      ),
    );
    await store.load(AREA);
    store.fill('a');

    expect(store.startNewDay(AREA)).toEqual({ placed: 1, total: 1 });
    expect(store.celebrating.has('a')).toBe(true);
    expect(store.tasks.map((t) => [t.title, t.done])).toEqual([
      ['Gym', 3],
      ['Gym', 0],
    ]);

    store.remove('a');
    expect(store.tasks.map((t) => [t.title, t.done, t.dailyId])).toEqual([['Gym', 0, 'd1']]);
  });

  it('shares the limit between daily tasks and other bars', async () => {
    const dailyTasks = Array.from({ length: 10 }, (_, i) => ({
      id: `d${i}`,
      title: `Daily ${i}`,
      unit: 'times' as const,
      segments: 2,
    }));
    loadTasks.mockResolvedValue(save([task({ id: 'a', title: 'Daily 0', dailyId: 'd0' })], dailyTasks));
    await store.load(AREA);
    expect(store.used).toBe(10);

    for (let i = 0; i < 10; i++) {
      expect(store.add({ title: `Task ${i}`, unit: 'times', amount: 1, colorIndex: 0 }, AREA)).toBeNull();
    }
    expect(store.used).toBe(MAX_ITEMS);
    expect(store.add({ title: 'One more', unit: 'times', amount: 1, colorIndex: 0 }, AREA)).toBe('full');
  });

  it('replaces bars of edited daily tasks and keeps bars of removed ones', async () => {
    loadTasks.mockResolvedValue(
      save(
        [
          task({ id: 'a', title: 'Gym', done: 2, colorIndex: 4, dailyId: 'd1' }),
          task({ id: 'b', title: 'Read', done: 1, y: 500, dailyId: 'd2' }),
        ],
        [
          { id: 'd1', title: 'Gym', unit: 'hours', segments: 4 },
          { id: 'd2', title: 'Read', unit: 'hours', segments: 4 },
        ],
      ),
    );
    await store.load(AREA);

    expect(store.saveDailyTasks([{ id: 'd1', title: 'Gym', unit: 'hours', segments: 6 }], AREA)).toBe(0);

    expect(find(store, 'a')).toBeUndefined();
    expect(store.tasks.map((t) => [t.title, t.segments, t.done, t.colorIndex, t.dailyId])).toEqual([
      ['Read', 4, 1, 0, undefined],
      ['Gym', 6, 0, 4, 'd1'],
    ]);
    expect([...store.fresh]).toEqual([store.tasks[1].id]);
    expect(store.dailyTasks).toEqual([{ id: 'd1', title: 'Gym', unit: 'hours', segments: 6 }]);
  });

  it('stops working on a bar whose daily task was edited', async () => {
    loadTasks.mockResolvedValue(
      save([task({ id: 'h', title: 'Gym', dailyId: 'd1' })], [{ id: 'd1', title: 'Gym', unit: 'hours', segments: 4 }]),
    );
    await store.load(AREA);
    store.startWork('h');

    store.saveDailyTasks([{ id: 'd1', title: 'Gym', unit: 'times', segments: 4 }], AREA);
    expect(store.working).toBeNull();
    expect(store.tasks.map((t) => [t.unit, t.done])).toEqual([['times', 0]]);
  });

  it('keeps working when a daily task edit does not touch the worked-on bar', async () => {
    loadTasks.mockResolvedValue(
      save(
        [task({ id: 'h', title: 'Taxes' }), task({ id: 'g', title: 'Gym', y: 500, dailyId: 'd1' })],
        [{ id: 'd1', title: 'Gym', unit: 'hours', segments: 4 }],
      ),
    );
    await store.load(AREA);
    store.startWork('h');

    store.saveDailyTasks([{ id: 'd1', title: 'Gym', unit: 'hours', segments: 6 }], AREA);
    expect(store.working?.id).toBe('h');
  });
});
