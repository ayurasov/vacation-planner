// Логика очереди согласования (v1.2.0, эпик 1 «Согласование под нагрузкой»):
// срочность заявки, пригодность к массовому согласованию, подсказки по балансу.
// Чистые функции без БД — тестируются напрямую (см. approvals.spec.ts).
import type { Balance, VacationRequest } from '@/api/client';
import { calendarDays } from './dates';

/** Заявка считается срочной, если отпуск начинается в ближайшие дни (или уже идёт). */
export const URGENT_DAYS = 7;

/** Сколько дней до начала отпуска; отрицательное — отпуск уже начался. */
export function daysUntilStart(start: string, today: string): number {
  return calendarDays(today, start) - 1;
}

/** Подпись срочности для карточки: null — не срочная, показывать нечего. */
export function urgencyLabel(start: string, today: string): string | null {
  const d = daysUntilStart(start, today);
  if (d < 0) return 'отпуск уже начался';
  if (d === 0) return 'начинается сегодня';
  if (d <= URGENT_DAYS) return `через ${d} дн.`;
  return null;
}

/**
 * Пригодна ли заявка к массовому согласованию «всё без пересечений»:
 * обычный или перенос отпуска, без пересечений с коллегами. Удаление
 * согласованного отпуска и материнский отпуск требуют решения глазами.
 */
export function isMassApprovable(
  r: Pick<VacationRequest, 'pendingDeletion' | 'type' | 'start' | 'end'>,
  overlapCount: number,
): boolean {
  return !r.pendingDeletion && r.type === 'vacation' && overlapCount === 0;
}

/** Самая длинная часть среди заявок (календарные дни, ст. 125 ТК РФ). */
export function longestPendingStretch(requests: Array<{ start: string; end: string }>): number {
  return requests.reduce((max, r) => Math.max(max, calendarDays(r.start, r.end)), 0);
}

/**
 * Риск по ст. 125: в году не будет части ≥14 дней. Согласованная часть
 * известна из баланса (hasFourteenDayStretch), ожидающие — из очереди
 * (включая рассматриваемую заявку).
 */
export function fourteenDayRisk(hasApprovedStretch: boolean, pendingStretch: number): boolean {
  return !hasApprovedStretch && pendingStretch < 14;
}

/** Баланс к показу в карточке: доступно уже без ожидающих заявок, они отдельно. */
export interface BalanceView {
  /** Свободно после всех согласованных (Balance.remaining). */
  available: number;
  /** Дни в ожидающих заявках, включая рассматриваемую (Balance.pending). */
  reserved: number;
  /** Ожидающие заявки запросят больше, чем есть: согласование упрётся в лимит. */
  overdraft: boolean;
}

export function balanceView(b: Balance): BalanceView {
  return {
    available: b.remaining,
    reserved: b.pending,
    overdraft: b.remaining - b.pending < 0,
  };
}
