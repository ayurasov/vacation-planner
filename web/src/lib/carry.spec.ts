import { describe, expect, it } from 'vitest';
import { carryWarning } from './carry';

describe('предупреждение о переносе дней (v1.3.0)', () => {
  it('нет переноса — нет предупреждения', () => {
    expect(carryWarning(0, '2026-11-21')).toBeNull();
    expect(carryWarning(-1, '2026-11-21')).toBeNull();
  });

  it('до конца года больше двух месяцев — напоминание спит', () => {
    expect(carryWarning(9.33, '2026-09-01')!.burn).toBe(false);
    expect(carryWarning(9.33, '2026-09-01')!.daysLeft).toBe(121);
  });

  it('последние два месяца — перенос «сгорает» в напоминании', () => {
    const w = carryWarning(5, '2026-11-21')!;
    expect(w.burn).toBe(true);
    expect(w.daysLeft).toBe(40);
  });

  it('31 декабря — последний день', () => {
    expect(carryWarning(1, '2026-12-31')).toEqual({ burn: true, daysLeft: 0 });
  });
});
