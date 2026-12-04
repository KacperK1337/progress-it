import { SvelteSet } from 'svelte/reactivity';
import { toggleDaily, usedItems } from './dailyTasks';
import { ipc } from './ipc';
import { reflow } from './layout';
import { applyDailyEdits, createTask, fillOne, startNewDay, undoOne, type CreateError } from './tasks';
import { minuteMs, nextTickMs, tickClock, type WorkClock } from './work';
import { MAX_ITEMS, SAVE_VERSION, TITLE_MAX, type DailyTask, type NewTaskInput, type Rect, type Task } from './types';

const SAVE_DELAY_MS = 300;

export class TaskStore {
  tasks = $state<Task[]>([]);
  dailyTasks = $state<DailyTask[]>([]);
  /** Places taken in the shared `MAX_ITEMS` limit of daily tasks and bars. */
  used = $derived(usedItems(this.tasks, this.dailyTasks));
  /** Bars playing the finish animation. They can't be clicked any more. */
  celebrating = new SvelteSet<string>();
  /** Bars just created, so they fly in from the Add button. */
  fresh = new SvelteSet<string>();
  /**
   * The hours bar being worked on right now, and its clock. Only one at a time. Not saved:
   * closing the app stops working.
   */
  working = $state<({ id: string } & WorkClock) | null>(null);
  /** Length of one minute of work (a real minute; shorter in dev when overridden). */
  readonly minuteMs = minuteMs();

  #saveTimer: ReturnType<typeof setTimeout> | undefined;
  #minuteTimer: ReturnType<typeof setTimeout> | undefined;

  async load(area: Rect) {
    const save = await ipc.loadTasks();
    // Names from before the 30-character limit get cut, so their bars still fit them.
    const valid = save.tasks
      .filter((t) => t.segments > 0 && t.done < t.segments)
      .slice(0, MAX_ITEMS)
      .map((t) => ({ ...t, title: t.title.slice(0, TITLE_MAX) }));
    this.tasks = reflow(valid, area);
    this.dailyTasks = (save.dailyTasks ?? []).map((d) => ({ ...d, title: d.title.slice(0, TITLE_MAX) }));
    // Positions may have moved to fit this screen.
    this.#scheduleSave();
  }

  reflow(area: Rect) {
    this.tasks = reflow(this.tasks, area);
    this.#scheduleSave();
  }

  /** Adds a bar; other bars may move to make room. Returns the reason on failure. */
  add(input: NewTaskInput, area: Rect): CreateError | null {
    const result = createTask(input, area, this.tasks, this.dailyTasks);
    if ('error' in result) return result.error;
    this.tasks = result.tasks;
    this.fresh.clear();
    this.fresh.add(result.task.id);
    this.#scheduleSave();
    return null;
  }

  /** Adds one segment (times bar) or one minute (hours bar). Returns true when the task is now complete. */
  fill(id: string): boolean {
    const i = this.#index(id);
    if (i < 0 || this.celebrating.has(id)) return false;
    const { task, completed } = fillOne(this.tasks[i]);
    this.tasks[i] = task;
    if (completed) this.celebrating.add(id);
    this.#scheduleSave();
    return completed;
  }

  /** Takes one segment back from a times bar. Hours bars have no undo. */
  undo(id: string) {
    const i = this.#index(id);
    if (i < 0 || this.celebrating.has(id) || this.tasks[i].unit !== 'times' || this.tasks[i].done === 0) return;
    this.tasks[i] = undoOne(this.tasks[i]);
    this.#scheduleSave();
  }

  remove(id: string) {
    if (this.working?.id === id) this.stopWork();
    this.tasks = this.tasks.filter((t) => t.id !== id);
    this.celebrating.delete(id);
    this.fresh.delete(id);
    this.#scheduleSave();
  }

  clearAll() {
    this.stopWork();
    this.tasks = [];
    this.celebrating.clear();
    this.fresh.clear();
    this.#scheduleSave();
  }

  /** Empties the daily task bars on screen and adds the missing ones. Other bars keep their progress. */
  startNewDay(area: Rect): { placed: number; total: number } {
    const { tasks, added, reset } = startNewDay(
      $state.snapshot(this.tasks),
      $state.snapshot(this.dailyTasks),
      area,
      this.celebrating,
    );
    // An emptied bar starts idle; work on any other bar goes on.
    if (this.working && reset.includes(this.working.id)) this.stopWork();
    this.fresh.clear();
    for (const id of added) this.fresh.add(id);
    this.tasks = tasks;
    this.#scheduleSave();
    return { placed: reset.length + added.length, total: this.dailyTasks.length };
  }

  /** Daily button on a bar. Returns false when the daily tasks list is full. */
  toggleDaily(id: string): boolean {
    const i = this.#index(id);
    if (i < 0) return true;
    const result = toggleDaily($state.snapshot(this.tasks[i]), $state.snapshot(this.dailyTasks));
    if ('error' in result) return false;
    this.dailyTasks = result.dailyTasks;
    this.tasks[i] = result.task;
    this.#scheduleSave();
    return true;
  }

  /**
   * Saves the list from the settings modal. Bars of edited daily tasks are added again, empty;
   * bars of removed ones stay as normal bars. Returns how many edited bars didn't fit back.
   */
  saveDailyTasks(next: DailyTask[], area: Rect): number {
    const { tasks, added, removed } = applyDailyEdits(
      $state.snapshot(this.tasks),
      $state.snapshot(this.dailyTasks),
      next,
      area,
      this.celebrating,
    );
    // A bar that is added again starts idle.
    if (this.working && removed.includes(this.working.id)) this.stopWork();
    if (added.length) {
      this.fresh.clear();
      for (const id of added) this.fresh.add(id);
    }
    this.tasks = tasks;
    this.dailyTasks = next;
    this.#scheduleSave();
    return removed.length - added.length;
  }

  /** Starts working on an hours bar, if nothing else is being worked on. */
  startWork(id: string) {
    const task = this.tasks.find((t) => t.id === id);
    if (!task || task.unit !== 'hours' || this.working || this.celebrating.has(id)) return;
    this.working = { id, startedAt: Date.now(), counted: 0 };
    this.#scheduleMinute();
  }

  /** Stops working. The minute in progress is dropped; starting again begins a new one. */
  stopWork() {
    clearTimeout(this.#minuteTimer);
    this.working = null;
  }

  #scheduleMinute() {
    clearTimeout(this.#minuteTimer);
    if (!this.working) return;
    const wait = nextTickMs(this.working, Date.now(), this.minuteMs);
    this.#minuteTimer = setTimeout(() => this.#minuteDone(), wait);
  }

  /**
   * A minute passed: add it (and any the timer missed by firing late) to the bar, then wait
   * for the next one, unless the bar is full.
   */
  #minuteDone() {
    const w = this.working;
    if (!w) return;
    const { add, clock } = tickClock(w, Date.now(), this.minuteMs);
    this.working = { id: w.id, ...clock };
    for (let n = 0; n < add; n++) {
      if (this.fill(w.id) || this.#index(w.id) < 0) {
        this.stopWork();
        return;
      }
    }
    this.#scheduleMinute();
  }

  #index(id: string) {
    return this.tasks.findIndex((t) => t.id === id);
  }

  #scheduleSave() {
    clearTimeout(this.#saveTimer);
    this.#saveTimer = setTimeout(() => {
      // Finished tasks are dropped on load anyway, but don't write them at all.
      const tasks = $state.snapshot(this.tasks).filter((t) => t.done < t.segments);
      const dailyTasks = $state.snapshot(this.dailyTasks);
      ipc.saveTasks({ version: SAVE_VERSION, tasks, dailyTasks }).catch((e) => console.error('save failed', e));
    }, SAVE_DELAY_MS);
  }
}

/** The one store the app uses. Tests build their own `TaskStore` instead. */
export const taskStore = new TaskStore();
