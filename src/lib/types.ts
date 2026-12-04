export type Unit = 'hours' | 'times';

export interface Task {
  id: string;
  title: string;
  unit: Unit;
  /** Hours: length in minutes (the bar is one smooth fill). Times: number of small rectangles. */
  segments: number;
  /** Hours: minutes logged. Times: how many segments are lit. */
  done: number;
  colorIndex: number;
  /** Top-left corner in logical px, relative to the overlay window. */
  x: number;
  y: number;
  createdAt: number;
  /** The daily task this bar matches. Cleared when that daily task is edited or removed. */
  dailyId?: string;
}

/** A saved bar template that comes back empty every new day. */
export interface DailyTask {
  id: string;
  title: string;
  unit: Unit;
  segments: number;
  /** Bar color, so daily bars look the same every day. */
  colorIndex?: number;
}

export interface SaveFile {
  version: number;
  tasks: Task[];
  dailyTasks: DailyTask[];
}

/** Format of the save file. Must match `SAVE_VERSION` in src-tauri/src/storage.rs. */
export const SAVE_VERSION = 2;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface NewTaskInput {
  title: string;
  unit: Unit;
  /** Hours (0.25 steps, so 15 minutes) or times, depending on `unit`. */
  amount: number;
  colorIndex: number;
}

export const LIMITS = {
  hours: { min: 0.25, max: 4, step: 0.25, initial: 3 },
  times: { min: 1, max: 10, step: 1, initial: 3 },
} as const satisfies Record<Unit, { min: number; max: number; step: number; initial: number }>;

/** Longest task name. Bars are sized so a name this long always fits. */
export const TITLE_MAX = 30;
/**
 * Daily tasks and bars share this limit: each daily task takes one place (its bar on screen
 * too), and each bar that isn't a daily task takes one. See `usedItems`.
 * Mirrors `MAX_ITEMS` in src-tauri/src/storage.rs; change both together.
 */
export const MAX_ITEMS = 20;
/** Shown wherever adding is blocked by `MAX_ITEMS`. */
export const LIMIT_MESSAGE = `Can't add - you reached ${MAX_ITEMS} tasks limit`;

/** Names are compared trimmed and case-insensitive: "Gym " and "gym" are the same. */
export function sameName(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export const MINUTES_PER_HOUR = 60;

/** Hours bars count minutes, times bars count segments. */
export function toSegments(unit: Unit, amount: number): number {
  const { min, max } = LIMITS[unit];
  const clamped = Math.min(max, Math.max(min, amount));
  return unit === 'hours' ? Math.round(clamped * MINUTES_PER_HOUR) : Math.round(clamped);
}

/** Value of `count` segments in the task's own unit. */
export function segmentsToAmount(unit: Unit, count: number): number {
  return unit === 'hours' ? count / MINUTES_PER_HOUR : count;
}

/**
 * Minutes as hours and minutes: 95 is "1 h 35 min". Minutes always have two digits, so the
 * text is the same length for every value up to 9 h 59 min and bars never change size.
 */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / MINUTES_PER_HOUR);
  const rest = String(minutes % MINUTES_PER_HOUR).padStart(2, '0');
  return `${hours} h ${rest} min`;
}

/** A chosen amount, short: "15 min", "1 h 15 min", "4 h" or "3 ×". */
export function formatAmount(unit: Unit, amount: number): string {
  if (unit === 'times') return `${amount} ×`;
  const total = Math.round(amount * MINUTES_PER_HOUR);
  const hours = Math.floor(total / MINUTES_PER_HOUR);
  const minutes = total % MINUTES_PER_HOUR;
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

/** Short progress text, e.g. "0 h 19 min / 1 h 30 min" or "3 / 10 ×". */
export function formatProgress(task: Pick<Task, 'unit' | 'segments' | 'done'>): string {
  if (task.unit === 'hours') return `${formatDuration(task.done)} / ${formatDuration(task.segments)}`;
  return `${task.done} / ${task.segments} ×`;
}
