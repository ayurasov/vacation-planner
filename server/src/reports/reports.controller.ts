// Выгрузка отпусков за период в XLSX (Ф12): администратор — организация,
// руководитель — свой отдел. Без логинов и паролей (docs/specs/02-api-spec.md).
import { Controller, Get, Query, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsISO8601, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import type { Response } from 'express';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../infra/prisma.service';
import { directReports } from '../requests/approval-scope';
import { ProblemException } from '../infra/problems';
import { AuditService } from '../audit/audit.service';
import { AnalyticsService } from '../analytics/analytics.service';
import { deptLabels } from '../org/org.service';
import { CurrentUser } from '../auth/guards';
import { calendarDays, vacationDays } from '../requests/balance';
import type { AccessClaims } from '../auth/token.service';
import { buildCompensation, buildT6 } from './t6';
import { ABSENCE_LABEL } from '../requests/requests.service';

export class CarryOverYearQuery {
  @IsInt() @Min(2000) @Max(2100)
    year!: number;
}

export class T6Query {
  @IsInt()
    request!: number;
}

export class CompensationQuery {
  @IsInt()
    employee!: number;

  @IsNumber()
    rate!: number;

  @IsOptional() @IsISO8601()
    on?: string;
}

export class ReportQuery {
  @IsISO8601({})
    from!: string;

  @IsISO8601({})
    to!: string;
}

@ApiTags('reports')
@UseGuards()
@Controller('api/v1/reports')
export class ReportsController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly analytics: AnalyticsService,
  ) {}

  @Get('vacations')
  @ApiOperation({ operationId: 'exportVacations', summary: 'Выгрузка отпусков за период (XLSX)' })
  async vacations(
    @CurrentUser() user: AccessClaims,
      @Query() q: ReportQuery,
      @Res() res: Response,
  ): Promise<void> {
    if (q.from > q.to) throw new ProblemException('validation/bad-date-range');
    const from = new Date(q.from);
    const to = new Date(q.to);

    const me = await this.prisma.employee.findUnique({
      where: { id: user.sub },
      include: { managedDepts: { select: { id: true } } },
    });
    if (!me) throw new ProblemException('not-found');
    const subordinates = await directReports(this.prisma, me.id);
    const labels = await deptLabels(this.prisma);
    // Администратор и кадровая служба — вся организация; руководитель подразделения — его подразделения
    // с вложенными (v1.1.0) и явные подчинённые; руководитель без подразделений — подчинённые и он сам.
    // (До v0.3.0 последний случай получал выгрузку всей организации.)
    let scope: Scope = { kind: 'all' };
    let scopeLabel = 'organization';
    if (!me.isAdmin && !me.isHr) {
      if (!me.managedDepts.length && !subordinates.length) {
        throw new ProblemException('auth/forbidden', 'Выгрузка доступна руководителям и администраторам');
      }
      const depts = [...new Set(me.managedDepts.flatMap((d) => labels.tree.subtree(d.id)))];
      scope = { kind: 'team', depts, ids: [me.id, ...subordinates] };
      scopeLabel = me.managedDepts.length ? me.managedDepts.map((d) => labels.label(d.id)).join(', ') : 'subordinates';
    }

    // Строки — простым SQL (25 тыс. отпусков организации через вложенную выборку Prisma —
    // сотни миллисекунд работы процессора), книга пишется потоком прямо в ответ (v0.5.0):
    // раньше сборка в памяти останавливала обработку всех остальных запросов на ~0,7 с.
    const where = scopeSql(scope);
    const rows = await this.prisma.$queryRaw<ExportRow[]>`
      SELECT e.name, e.position, e.dept_id, to_char(v.start_date, 'YYYY-MM-DD') AS s, to_char(v.end_date, 'YYYY-MM-DD') AS e,
             v.status::text AS status, v.type::text AS type, v.comment
        FROM vacation_requests v JOIN employees e ON e.id = v.employee_id
       WHERE v.start_date <= ${to} AND v.end_date >= ${from} AND v.status IN ('approved', 'pending') ${where}
       ORDER BY v.start_date, e.name, v.id`;

    // Праздники всех затронутых лет: дни отпуска без нерабочих праздничных (ТК РФ ст. 120)
    const years = [...new Set(rows.flatMap((r) => [Number(r.s.slice(0, 4)), Number(r.e.slice(0, 4))]))];
    const calendars = await this.prisma.productionCalendar.findMany({ where: { year: { in: years } } });
    const holidays = new Set(calendars.flatMap((c) => (Array.isArray(c.holidays) ? (c.holidays as string[]) : [])));

    await this.audit.record(this.prisma, {
      actorId: user.sub, action: 'report.exported', entity: 'report', entityId: 'vacations',
      after: { from: q.from, to: q.to, rows: rows.length, scope: scopeLabel },
    });

    res.status(200)
      .contentType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .setHeader('Content-Disposition', `attachment; filename="vacations-${q.from}_${q.to}.xlsx"`);
    const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ stream: res, useStyles: true, useSharedStrings: false });
    wb.creator = 'Планировщик отпусков';
    const ws = wb.addWorksheet('Отпуска');
    ws.columns = [
      { header: 'Сотрудник', key: 'name', width: 32 },
      { header: 'Должность', key: 'position', width: 28 },
      { header: 'Подразделение', key: 'dept', width: 26 },
      // Даты — значения Excel в формате ДД.ММ.ГГГГ (ТЗ, НФ-6): сортируются и считаются как даты (v1.0.0)
      { header: 'Начало', key: 'start', width: 12, style: { numFmt: 'dd.mm.yyyy' } },
      { header: 'Окончание', key: 'end', width: 12, style: { numFmt: 'dd.mm.yyyy' } },
      { header: 'Календарных дней', key: 'days', width: 18 },
      { header: 'Дней отпуска', key: 'vacationDays', width: 15 },
      { header: 'Статус', key: 'status', width: 16 },
      { header: 'Тип', key: 'type', width: 12 },
      { header: 'Комментарий', key: 'comment', width: 36 },
    ];
    ws.getRow(1).font = { bold: true };
    ws.getRow(1).commit();
    const ruStatus: Record<string, string> = { approved: 'согласован', pending: 'на согласовании' };
    const ruType: Record<string, string> = { vacation: 'отпуск', maternity: 'декрет' };
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      ws.addRow({
        name: r.name,
        position: r.position ?? '',
        dept: labels.label(r.dept_id) ?? '',
        start: new Date(`${r.s}T00:00:00Z`),
        end: new Date(`${r.e}T00:00:00Z`),
        days: calendarDays(r.s, r.e),
        vacationDays: vacationDays(r.s, r.e, holidays),
        status: ruStatus[r.status] ?? r.status,
        type: ruType[r.type] ?? r.type,
        comment: r.comment ?? '',
      }).commit();
      if (i % 100 === 99) await new Promise((resolve) => setImmediate(resolve)); // уступить другим запросам
    }
    ws.commit();
    await wb.commit();
  }

  @Get('t6')
  @ApiOperation({ operationId: 'exportT6', summary: 'Приказ о предоставлении отпуска по форме Т-6 (XLSX; кадровая служба)' })
  async t6(@CurrentUser() user: AccessClaims, @Query() q: T6Query, @Res() res: Response): Promise<void> {
    const me = await this.assertStaff(user, 'Приказ Т-6 — кадровой службе');
    const r = await this.prisma.vacationRequest.findUnique({
      where: { id: Number(q.request) },
      include: { employee: { select: { name: true, position: true, deptId: true, personnelNumber: true } } },
    });
    if (!r || r.status !== 'approved') throw new ProblemException('not-found', 'Т-6 — по согласованной заявке');
    const labels = await deptLabels(this.prisma);
    const st = await this.prisma.orgSettings.findUnique({ where: { id: 1 } });
    const start = r.startDate.toISOString().slice(0, 10);
    const year = Number(start.slice(0, 4));
    const holidays = await this.holidaysOf(year);
    const buf = await buildT6({
      orgName: st?.orgName ?? null, orgOkpo: st?.orgOkpo ?? null,
      docNumber: `Т6-${r.id}`, docDate: new Date().toISOString().slice(0, 10),
      name: r.employee.name, position: r.employee.position, dept: labels.label(r.employee.deptId), tabNumber: r.employee.personnelNumber,
      typeLabel: r.type === 'vacation' ? 'ежегодный оплачиваемый отпуск' : ABSENCE_LABEL[r.type] ?? r.type,
      start, end: r.endDate.toISOString().slice(0, 10),
      days: vacationDays(start, r.endDate.toISOString().slice(0, 10), holidays),
      workYearFrom: `${year - 1}-01-01`, workYearTo: `${year}-12-31`,
      headPosition: st?.headPosition ?? null, headName: st?.headName ?? null,
    });
    await this.audit.record(this.prisma as never, {
      actorId: me.id, action: 'report.exported', entity: 'report', entityId: `t6:${r.id}`, after: { request: r.id },
    });
    res.status(200).contentType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .setHeader('Content-Disposition', `attachment; filename="t6-${r.id}.xlsx"`).send(buf);
  }

  @Get('compensation')
  @ApiOperation({ operationId: 'compensationReport', summary: 'Компенсация за неиспользованный отпуск (ст. 127 ТК РФ; кадровая служба)' })
  async compensation(@CurrentUser() user: AccessClaims, @Query() q: CompensationQuery, @Res() res: Response): Promise<void> {
    const me = await this.assertStaff(user, 'Компенсация — кадровой службе');
    const on = q.on ?? new Date().toISOString().slice(0, 10);
    const e = await this.prisma.employee.findUnique({ where: { id: Number(q.employee) } });
    if (!e || !e.isActive) throw new ProblemException('not-found');
    const b = await this.requestsBalance(q.employee, Number(on.slice(0, 4)));
    const st = await this.prisma.orgSettings.findUnique({ where: { id: 1 } });
    const labels = await deptLabels(this.prisma);
    const buf = await buildCompensation({
      orgName: st?.orgName ?? null, name: e.name, position: e.position, dept: labels.label(e.deptId), tabNumber: e.personnelNumber,
      on, entitlement: b.entitlement, used: b.used, pending: b.pending, remaining: b.remaining,
      rate: Number(q.rate), headName: st?.headName ?? null,
    });
    await this.audit.record(this.prisma as never, {
      actorId: me.id, action: 'report.exported', entity: 'report', entityId: `compensation:${q.employee}`,
      after: { employee: q.employee, rate: Number(q.rate), on },
    });
    res.status(200).contentType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .setHeader('Content-Disposition', `attachment; filename="compensation-${q.employee}.xlsx"`).send(buf);
  }

  @Get('carry-over')
  @ApiOperation({ operationId: 'exportCarryOver', summary: 'Реестр перенесённых дней в XLSX (кадровая служба)' })
  async carryOverXlsx(@CurrentUser() user: AccessClaims, @Query() q: CarryOverYearQuery, @Res() res: Response): Promise<void> {
    const me = await this.assertStaff(user, 'Реестр переносов — кадровой службе');
    const reg = await this.analytics.carryOver(q.year);
    const labels = await deptLabels(this.prisma);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'Планировщик отпусков';
    const ws = wb.addWorksheet('Переносы ' + q.year);
    ws.columns = [
      { header: 'Сотрудник', key: 'name', width: 34 },
      { header: 'Подразделение', key: 'dept', width: 30 },
      { header: 'Перенос, дн.', key: 'carry', width: 14, style: { numFmt: '0.##' } },
      { header: 'Использовано из переноса, дн.', key: 'used', width: 24, style: { numFmt: '0.##' } },
      { header: 'Спланировано, дн.', key: 'planned', width: 16, style: { numFmt: '0.##' } },
      { header: 'Сгорит, дн.', key: 'burns', width: 12, style: { numFmt: '0.##' } },
    ];
    ws.getRow(1).font = { bold: true };
    for (const it of reg.items) {
      ws.addRow({ name: it.name, dept: it.dept ?? '', carry: it.carryOver, used: it.used, planned: it.planned, burns: it.burns });
    }
    const sum = (k: 'carryOver' | 'used' | 'planned' | 'burns') => Math.round(reg.items.reduce((n, r) => n + r[k], 0) * 100) / 100;
    const total = ws.addRow({ name: 'Итого', dept: '', carry: sum('carryOver'), used: sum('used'), planned: sum('planned'), burns: sum('burns') });
    total.font = { bold: true };
    // Сгорание — красным: проверке ГИТ нужен акцент на задолженности
    for (let i = 2; i <= ws.rowCount; i++) {
      if (Number(ws.getCell(`F${i}`).value) > 0) ws.getCell(`F${i}`).font = { color: { argb: 'FFD01E23' }, bold: ws.getCell(`F${i}`).font?.bold };
    }
    ws.addRow([]);
    ws.addRow([`Правило: перенос действует ${reg.carryOverMonths} мес. с 1 января ${q.year}` + (reg.carryOverMonths < 12 ? `; остаток сгорает ${reg.burnDate}` : '') + '. Ст. 124 ТК РФ.']);

    await this.audit.record(this.prisma as never, {
      actorId: me.id, action: 'report.exported', entity: 'report', entityId: 'carry-over',
      after: { year: q.year, rows: reg.items.length },
    });
    const buf = await wb.xlsx.writeBuffer();
    res.status(200).contentType('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .setHeader('Content-Disposition', `attachment; filename="carry-over-${q.year}.xlsx"`).send(Buffer.from(buf));
  }

  /** Права кадровой службы/администратора для отчётов. */
  private async assertStaff(user: AccessClaims, what: string) {
    const me = await this.prisma.employee.findUnique({ where: { id: user.sub } });
    if (!me) throw new ProblemException('not-found');
    if (!me.isAdmin && !me.isHr) throw new ProblemException('auth/forbidden', what);
    return me;
  }

  private async holidaysOf(year: number): Promise<Set<string>> {
    const c = await this.prisma.productionCalendar.findUnique({ where: { year } });
    return new Set(Array.isArray(c?.holidays) ? (c!.holidays as string[]) : []);
  }

  private async requestsBalance(employeeId: number, year: number) {
    const e = await this.prisma.employee.findUnique({ where: { id: employeeId } });
    const from = new Date(Date.UTC(year, 0, 1));
    const to = new Date(Date.UTC(year, 11, 31));
    const reqs = await this.prisma.vacationRequest.findMany({
      where: { employeeId, type: 'vacation', startDate: { lte: to }, endDate: { gte: from }, status: 'approved' },
    });
    const hol = await this.holidaysOf(year);
    let used = 0;
    for (const r of reqs) {
      for (let d = new Date(Math.max(r.startDate.getTime(), from.getTime())); d <= new Date(Math.min(r.endDate.getTime(), to.getTime())); d.setUTCDate(d.getUTCDate() + 1)) {
        if (!hol.has(d.toISOString().slice(0, 10))) used++;
      }
    }
    const entitlement = (e?.plannedDays ?? 28) + (e?.carryOver ?? 0);
    return { entitlement, used, pending: 0, remaining: Math.max(0, entitlement - used) };
  }
}

interface ExportRow { name: string; position: string | null; dept_id: number | null; s: string; e: string; status: string; type: string; comment: string | null }

type Scope = { kind: 'all' } | { kind: 'team'; depts: number[]; ids: number[] };

function scopeSql(scope: Scope): Prisma.Sql {
  if (scope.kind === 'team') return Prisma.sql`AND (e.dept_id = ANY(${scope.depts}::int[]) OR v.employee_id = ANY(${scope.ids}::int[]))`;
  return Prisma.empty;
}
