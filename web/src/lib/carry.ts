// Перенесённые с прошлого года дни (v1.3.0): предупреждение о сроках использования.
// Правило сгорания — настройка организации (заявка на контракт v1.3.0), поэтому
// здесь только честная подсказка без утверждений о политике. Чистые функции — см. carry.spec.ts.
import { calendarDays } from './dates';

export interface CarryWarning {
  /** Перенос стоит спланировать до конца года. */
  burn: boolean;
  /** Дней до 31 декабря. */
  daysLeft: number;
}

/** Порог напоминания: за столько дней до конца года перенос напоминает о себе. */
export const CARRY_WARN_DAYS = 60;

export function carryWarning(carryOver: number, today: string): CarryWarning | null {
  if (!(carryOver > 0)) return null;
  const yearEnd = `${today.slice(0, 4)}-12-31`;
  const daysLeft = calendarDays(today, yearEnd) - 1;
  return { burn: daysLeft <= CARRY_WARN_DAYS, daysLeft };
}
