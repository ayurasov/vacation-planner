import { describe, expect, it } from 'vitest';
import { dayStatuses, monthGrid } from './monthgrid';

describe('сетка месяца (эпик 7)', () => {
  it('недели с понедельника, шесть строк, соседние месяцы помечены', () => {
    const weeks = monthGrid(2027, 3); // апрель 2027: 1-е — четверг
    expect(weeks).toHaveLength(6);
    expect(weeks[0].map((c) => c.day)).toEqual([29, 30, 31, 1, 2, 3, 4]); // март + апрель
    expect(weeks[0][3].inMonth).toBe(true);
    expect(weeks[0][0].inMonth).toBe(false);
    expect(weeks[0][3].iso).toBe('2027-04-01');
  });

  it('февраль невисокосного года начинается в понедельник без «чужих» первых дней', () => {
    const weeks = monthGrid(2027, 1); // 1 февраля 2027 — понедельник
    expect(weeks[0][0]).toMatchObject({ iso: '2027-02-01', inMonth: true });
  });
});

describe('статусы дней (эпик 7)', () => {
  it('согласованный поверх ожидающего при пересечении', () => {
    const m = dayStatuses([
      { start: '2027-04-06', end: '2027-04-10', status: 'pending', type: 'vacation', pendingDeletion: false },
      { start: '2027-04-08', end: '2027-04-12', status: 'approved', type: 'vacation', pendingDeletion: false },
    ]);
    expect(m.get('2027-04-07')).toBe('pending');
    expect(m.get('2027-04-09')).toBe('approved');
  });

  it('ожидающий месяц не затирает материнский', () => {
    const m = dayStatuses([
      { start: '2027-05-01', end: '2027-05-31', status: 'pending', type: 'vacation', pendingDeletion: false },
      { start: '2027-05-10', end: '2027-08-10', status: 'approved', type: 'maternity', pendingDeletion: false },
    ]);
    expect(m.get('2027-05-20')).toBe('maternity');
  });

  it('отклонённые и отменённые не отмечаются', () => {
    const m = dayStatuses([
      { start: '2027-06-01', end: '2027-06-07', status: 'rejected', type: 'vacation', pendingDeletion: false },
      { start: '2027-06-10', end: '2027-06-14', status: 'cancelled', type: 'vacation', pendingDeletion: false },
    ]);
    expect(m.size).toBe(0);
  });

  it('согласованный с запросом удаления выглядит ожидающим', () => {
    const m = dayStatuses([
      { start: '2027-07-01', end: '2027-07-07', status: 'approved', type: 'vacation', pendingDeletion: true },
    ]);
    expect(m.get('2027-07-03')).toBe('pending');
  });
});
