// Focus time: hour-based bars are "worked on" with a timer instead of clicked up.
import type { Task } from './types';

/** Every minute of focused work adds one minute to an hours bar. */
export const MINUTE_MS = 60 * 1000;

/**
 * Dev builds can shorten the minute for testing: start with `VITE_MINUTE_MS=1000 npm run tauri dev`,
 * or set localStorage "progress-it:minute-ms" in the browser preview.
 */
export function minuteMs(): number {
  if (import.meta.env.DEV) {
    const fromEnv = Number(import.meta.env.VITE_MINUTE_MS);
    if (fromEnv > 0) return fromEnv;
    try {
      const override = Number(localStorage.getItem('progress-it:minute-ms'));
      if (override > 0) return override;
    } catch {
      // No storage: use the real length.
    }
  }
  return MINUTE_MS;
}

/** When work on a bar started, and how many whole minutes since then were already added. */
export interface WorkClock {
  startedAt: number;
  counted: number;
}

/**
 * A tick later than this many minutes means the computer slept, which isn't work. Smaller
 * delays are normal: the overlay sits behind other windows and its timers get slowed down.
 */
export const MAX_CATCH_UP_MINUTES = 5;

/**
 * Minutes to add on a timer tick at `now`, and the clock to keep. Minutes are measured from
 * `startedAt`, so a late tick still adds every whole minute it missed and the time doesn't
 * drift. After a sleep (see `MAX_CATCH_UP_MINUTES`) nothing is added; the next minute
 * starts at `now`, so the minute in progress is dropped, like when work is stopped.
 */
export function tickClock(clock: WorkClock, now: number, minute: number): { add: number; clock: WorkClock } {
  const due = Math.floor((now - clock.startedAt) / minute) - clock.counted;
  if (due <= 0) return { add: 0, clock };
  if (due > MAX_CATCH_UP_MINUTES)
    return { add: 0, clock: { startedAt: now - clock.counted * minute, counted: clock.counted } };
  return { add: due, clock: { startedAt: clock.startedAt, counted: clock.counted + due } };
}

/** Time until the next whole minute on the clock, never below zero. */
export function nextTickMs(clock: WorkClock, now: number, minute: number): number {
  return Math.max(0, clock.startedAt + (clock.counted + 1) * minute - now);
}

export type ClickAction = 'fill' | 'start' | 'stop' | 'locked';

/**
 * What a left click on a bar does.
 * - Another bar is being worked on: nothing (one task at a time).
 * - Times bar: adds one time, as before.
 * - Hours bar: starts working on it, or stops if it's the one being worked on.
 */
export function clickAction(task: Pick<Task, 'id' | 'unit'>, workingId: string | null): ClickAction {
  if (workingId !== null && workingId !== task.id) return 'locked';
  if (task.unit === 'times') return 'fill';
  return workingId === task.id ? 'stop' : 'start';
}
