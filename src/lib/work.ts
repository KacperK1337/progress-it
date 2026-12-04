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
