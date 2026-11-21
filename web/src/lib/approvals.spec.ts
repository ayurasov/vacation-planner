import { describe, expect, it } from 'vitest';
import { balanceView, daysUntilStart, fourteenDayRisk, isMassApprovable, longestPendingStretch, urgencyLabel } from './approvals';
import type { Balance } from '@/api/client';

describe('срочность заявки', () => {
  it('до начала отпуска считается в днях', () => {
    expect(daysUntilStart('2026-11-21', '2026-11-20')).toBe(1);
    expect(daysUntilStart('2026-11-20', '2026-11-20')).toBe(0);
    expect(daysUntilStart('2026-11-10', '2026-11-20')).toBe(-10);
  });

  it('подпись появляется только для ближайшей недели и уже идущих', () => {
    expect(urgencyLabel('2026-11-20', '2026-11-20')).toBe('начинается сегодня');
    expect(urgencyLabel('2026-11-23', '2026-11-20')).toBe('через 3 дн.');
    expect(urgencyLabel('2026-11-27', '2026-11-20')).toBe('через 7 дн.');
    expect(urgencyLabel('2026-11-28', '2026-11-20')).toBeNull();
    expect(urgencyLabel('2026-11-14', '2026-11-20')).toBe('отпуск уже начался');
  });
});

describe('пригодность к массовому согласованию', () => {
  const base = { pendingDeletion: false, type: 'vacation' as const, start: '2027-03-02', end: '2027-03-08' };

  it('обычная заявка без пересечений пригодна', () => {
    expect(isMassApprovable(base, 0)).toBe(true);
  });

  it('пересечения, удаление и материнский отпуск требуют решения глазами', () => {
    expect(isMassApprovable(base, 1)).toBe(false);
    expect(isMassApprovable({ ...base, pendingDeletion: true }, 0)).toBe(false);
    expect(isMassApprovable({ ...base, type: 'maternity' as const }, 0)).toBe(false);
  });
});

describe('риск отсутствия части ≥14 дней (ст. 125 ТК РФ)', () => {
  it('нет согласованной длинной части и ожидающие короткие — риск', () => {
    expect(fourteenDayRisk(false, longestPendingStretch([
      { start: '2027-03-02', end: '2027-03-08' },
      { start: '2027-05-11', end: '2027-05-16' },
    ]))).toBe(true);
  });

  it('длинная ожидающая заявка снимает риск', () => {
    expect(fourteenDayRisk(false, longestPendingStretch([{ start: '2027-06-01', end: '2027-06-14' }]))).toBe(false);
  });

  it('согласованная длинная часть уже есть — риска нет', () => {
    expect(fourteenDayRisk(true, 7)).toBe(false);
  });
});

describe('баланс в карточке согласования', () => {
  const balance = (over: Partial<Balance>): Balance => ({
    year: 2027, entitlement: 28, used: 10, pending: 14, remaining: 18, hasFourteenDayStretch: false, ...over,
  });

  it('доступно — после согласованных, ожидающие показываются отдельно', () => {
    expect(balanceView(balance({}))).toEqual({ available: 18, reserved: 14, overdraft: false });
  });

  it('перерасход: ожидающие запросят больше остатка', () => {
    expect(balanceView(balance({ remaining: 10, pending: 17 })).overdraft).toBe(true);
  });
});
