// Месячная сетка «Моего отпуска» (v1.2.0, эпик 7): телефон вместо ленты Ганта.
// Чистые функции — см. monthgrid.spec.ts.
import type { VacationRequest } from '@/api/client';

/** Статус дня для календаря: согласован / ожидает / по уходу — по пересечению заявок. */
export type DayKind = 'approved' | 'pending' | 'maternity';

export function dayStatuses(
  requests: Array<Pick<VacationRequest, 'start' | 'end' | 'status' | 'type' | 'pendingDeletion'>>,
): Map<string, DayKind> {
  const map = new Map<string, DayKind>();
  // Сначала ожидания, сверху — согласованные: решённый период важнее наложения
  const order: Record<DayKind, number> = { pending: 0, maternity: 1, approved: 2 };
  const list = [...requests].sort((a, b) => order[kindOf(a)] - order[kindOf(b)]);
  for (const r of list) {
    if (r.status !== 'approved' && r.status !== 'pending') continue;
    for (let d = new Date(`${r.start}T00:00:00Z`); d <= new Date(`${r.end}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
      map.set(d.toISOString().slice(0, 10), kindOf(r));
    }
  }
  return map;
}

function kindOf(r: Pick<VacationRequest, 'type' | 'status' | 'pendingDeletion'>): DayKind {
  if (r.type === 'maternity') return 'maternity';
  return r.status === 'approved' && !r.pendingDeletion ? 'approved' : 'pending';
}

export interface MonthCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

/** Сетки месяца неделями с понедельника: 6 строк, как настенный календарь. */
export function monthGrid(year: number, month: number): MonthCell[][] {
  const first = new Date(Date.UTC(year, month, 1));
  // Пн=0..Вс=6 (getUTCDay: Вс=0)
  const lead = (first.getUTCDay() + 6) % 7;
  const start = new Date(first);
  start.setUTCDate(start.getUTCDate() - lead);
  const weeks: MonthCell[][] = [];
  for (let w = 0; w < 6; w++) {
    const week: MonthCell[] = [];
    for (let d = 0; d < 7; d++) {
      const cur = new Date(start);
      cur.setUTCDate(start.getUTCDate() + w * 7 + d);
      const iso = cur.toISOString().slice(0, 10);
      week.push({ iso, day: cur.getUTCDate(), inMonth: cur.getUTCMonth() === month });
    }
    weeks.push(week);
  }
  return weeks;
}
