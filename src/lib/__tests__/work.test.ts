import { describe, expect, it } from 'vitest';
import { clickAction, MINUTE_MS, minuteMs } from '../work';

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
    expect(MINUTE_MS).toBe(60 * 1000);
    expect(minuteMs()).toBe(MINUTE_MS);
  });
});
