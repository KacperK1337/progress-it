import { afterEach, describe, expect, it, vi } from 'vitest';
import { clickAction, MAX_CATCH_UP_MINUTES, MINUTE_MS, minuteMs, nextTickMs, tickClock } from '../work';

afterEach(() => {
  vi.unstubAllEnvs();
});

const hours = { id: 'h', unit: 'hours' as const };
const hours2 = { id: 'h2', unit: 'hours' as const };
const times = { id: 't', unit: 'times' as const };

describe('clickAction', () => {
  it('starts and stops work on hours bars', () => {
    expect(clickAction(hours, null)).toBe('start');
    expect(clickAction(hours, 'h')).toBe('stop');
  });

  it('keeps the old behaviour for times bars', () => {
    expect(clickAction(times, null)).toBe('fill');
  });

  it('locks every other bar while one is being worked on', () => {
    expect(clickAction(hours2, 'h')).toBe('locked');
    expect(clickAction(times, 'h')).toBe('locked');
  });
});

describe('minuteMs', () => {
  it('is a real minute unless a dev override is set', () => {
    vi.stubEnv('VITE_MINUTE_MS', '');
    expect(MINUTE_MS).toBe(60 * 1000);
    expect(minuteMs()).toBe(MINUTE_MS);

    vi.stubEnv('VITE_MINUTE_MS', '1000');
    expect(minuteMs()).toBe(1000);
  });
});

describe('tickClock', () => {
  const M = 1000;
  const start = { startedAt: 10_000, counted: 0 };

  it('adds one minute on a tick that comes on time', () => {
    expect(tickClock(start, 10_000 + M, M)).toEqual({ add: 1, clock: { startedAt: 10_000, counted: 1 } });
  });

  it('adds nothing before the minute is full', () => {
    expect(tickClock(start, 10_000 + M - 1, M)).toEqual({ add: 0, clock: start });
  });

  it('adds every minute a late tick missed, so time does not drift', () => {
    const late = tickClock({ startedAt: 10_000, counted: 2 }, 10_000 + 4 * M + 500, M);
    expect(late).toEqual({ add: 2, clock: { startedAt: 10_000, counted: 4 } });
    // The next tick is due on the original minute grid, not a full minute after this one.
    expect(nextTickMs(late.clock, 10_000 + 4 * M + 500, M)).toBe(M - 500);
  });

  it('adds nothing after a sleep and starts the next minute from now', () => {
    const now = 10_000 + (MAX_CATCH_UP_MINUTES + 3) * M;
    const slept = tickClock({ startedAt: 10_000, counted: 2 }, now, M);
    expect(slept.add).toBe(0);
    expect(slept.clock.counted).toBe(2);
    expect(nextTickMs(slept.clock, now, M)).toBe(M);
  });

  it('catches up to the limit and no further', () => {
    const now = 10_000 + MAX_CATCH_UP_MINUTES * M;
    expect(tickClock(start, now, M).add).toBe(MAX_CATCH_UP_MINUTES);
  });
});

describe('nextTickMs', () => {
  it('never goes below zero', () => {
    expect(nextTickMs({ startedAt: 0, counted: 0 }, 5000, 1000)).toBe(0);
  });
});
