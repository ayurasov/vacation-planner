// Приказ о предоставлении отпуска, форма № Т-6 (ОКУД 0301005; постановление Госкомстата
// от 05.01.2004 № 1) — v1.3.0. Период работы «А» — ежегодный отпуск заявки, «Б» — иной вид.
import ExcelJS from 'exceljs';

const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const ru = (iso: string | null | Date) => {
  const s = iso instanceof Date ? iso.toISOString().slice(0, 10) : iso;
  return s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}` : '';
};
const quoted = (iso: string | null) => (iso ? `«${iso.slice(8, 10)}» ${MONTHS_GEN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)} г.` : '«____» ______________ 20____ г.');

const THIN = { style: 'thin' as const };
const BOX = { top: THIN, left: THIN, bottom: THIN, right: THIN };
const CENTER = { horizontal: 'center' as const, vertical: 'middle' as const, wrapText: true };

export interface T6Data {
  orgName: string | null; orgOkpo: string | null;
  docNumber: string; docDate: string;
  name: string; position: string | null; dept: string | null; tabNumber: string | null;
  typeLabel: string; start: string; end: string; days: number;
  workYearFrom: string; workYearTo: string;
  headPosition: string | null; headName: string | null;
}

export async function buildT6(d: T6Data): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Планировщик отпусков';
  const ws = wb.addWorksheet('Т-6', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [2, 16, 14, 13, 13, 14, 16, 18].map((width) => ({ width }));
  const font = { name: 'Arial', size: 10 };
  const put = (ref: string, value: string | number | null, style: Partial<ExcelJS.Style> = {}) => {
    const c = ws.getCell(ref);
    c.value = value ?? '';
    c.font = { ...font, ...(style.font ?? {}) };
    if (style.alignment) c.alignment = style.alignment;
    if (style.border) c.border = style.border;
    return c;
  };
  const merge = (range: string, value: string | number | null, style: Partial<ExcelJS.Style> = {}) => {
    ws.mergeCells(range);
    return put(range.split(':')[0], value, style);
  };

  // Шапка
  merge('G1:H1', 'Унифицированная форма № Т-6', { alignment: { horizontal: 'right' }, font: { size: 8 } });
  merge('G2:H2', 'Утверждена постановлением Госкомстата России от 05.01.2004 № 1', { alignment: { horizontal: 'right' }, font: { size: 8 } });
  put('H3', 'Код', { alignment: CENTER, border: BOX, font: { size: 8 } });
  merge('F4:G4', 'Форма по ОКУД', { alignment: { horizontal: 'right' }, font: { size: 8 } });
  put('H4', '0301005', { alignment: CENTER, border: BOX });
  merge('F5:G5', 'по ОКПО', { alignment: { horizontal: 'right' }, font: { size: 8 } });
  put('H5', d.orgOkpo ?? '', { alignment: CENTER, border: BOX });
  merge('A4:E5', d.orgName ?? '', { alignment: { horizontal: 'center', vertical: 'middle' }, font: { bold: true } });
  merge('A6:F6', 'наименование организации', { alignment: { horizontal: 'center' }, font: { size: 8, italic: true } });

  // Номер и дата
  merge('A8:C8', 'Номер документа', { alignment: CENTER, border: BOX, font: { size: 8 } });
  merge('D8:F8', 'Дата составления', { alignment: CENTER, border: BOX, font: { size: 8 } });
  put('A9', d.docNumber, { alignment: CENTER, border: BOX });
  put('D9', ru(d.docDate), { alignment: CENTER, border: BOX });

  merge('A11:D11', 'ПРЕДОСТАВИТЬ ОТПУСК', { alignment: { horizontal: 'center' }, font: { bold: true, size: 11 } });
  put('A13', 'Фамилия, имя, отчество', { font: { size: 8 } });
  merge('B13:H13', d.name, { border: { bottom: THIN }, alignment: CENTER });
  put('A14', 'Структурное подразделение', { font: { size: 8 } });
  merge('B14:H14', d.dept ?? '', { border: { bottom: THIN }, alignment: CENTER });
  put('A15', 'Должность', { font: { size: 8 } });
  merge('B15:H15', d.position ?? '', { border: { bottom: THIN }, alignment: CENTER });
  put('A16', 'Табельный номер', { font: { size: 8 } });
  merge('B16:C16', d.tabNumber ?? '', { border: { bottom: THIN }, alignment: CENTER });

  // Период работы
  put('A18', 'за период работы', { font: { size: 9 } });
  merge('B18:D18', `с ${quoted(d.workYearFrom)}`, { alignment: CENTER, border: { bottom: THIN } });
  merge('E18:H18', `по ${quoted(d.workYearTo)}`, { alignment: CENTER, border: { bottom: THIN } });

  // А/Б
  put('A20', 'А', { alignment: CENTER, font: { bold: true } });
  merge('B20:F20', d.typeLabel, { border: BOX, alignment: CENTER });
  put('G20', 'календарных дней');
  put('H20', d.days, { alignment: CENTER, border: BOX });
  merge('B21:H21', `с ${quoted(d.start)} по ${quoted(d.end)}`, { alignment: CENTER });

  // Подписи
  put('A24', 'Руководитель организации');
  put('F24', d.headPosition ?? '', { border: { bottom: THIN }, alignment: CENTER });
  put('H24', d.headName ?? '', { border: { bottom: THIN }, alignment: CENTER });
  merge('A25:E25', 'должность', { alignment: CENTER, font: { size: 8, italic: true } });
  merge('G25:H25', 'расшифровка подписи', { alignment: CENTER, font: { size: 8, italic: true } });
  put('A27', `Дата ${ru(d.docDate)}`);
  put('A29', 'С приказом (распоряжением) работник ознакомлен');
  put('H31', d.name, { border: { bottom: THIN }, alignment: CENTER });
  merge('G31:H31', d.name, { border: { bottom: THIN }, alignment: CENTER });
  put('A32', `Дата ${ru(d.docDate)}`);

  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

/** Компенсация за неиспользованный отпуск (ст. 127 ТК РФ) — расчётная книга. */
export async function buildCompensation(d: {
  orgName: string | null; name: string; position: string | null; dept: string | null; tabNumber: string | null;
  on: string; entitlement: number; used: number; pending: number; remaining: number;
  rate: number; headName: string | null;
}): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Планировщик отпусков';
  const ws = wb.addWorksheet('Компенсация');
  ws.columns = [{ header: 'Показатель', width: 44 }, { header: 'Значение', width: 22 }];
  ws.getRow(1).font = { bold: true };
  const rows: Array<[string, string | number]> = [
    ['Организация', d.orgName ?? ''],
    ['Сотрудник', d.name],
    ['Должность', d.position ?? ''],
    ['Подразделение', d.dept ?? ''],
    ['Табельный номер', d.tabNumber ?? ''],
    ['Дата расчёта', ru(d.on)],
    ['Положено дней (норма + перенос)', d.entitlement],
    ['Использовано дней', d.used],
    ['На согласовании дней', d.pending],
    ['Остаток дней (ст. 127 ТК РФ)', d.remaining],
    ['Среднедневной заработок, ₽ (введён кадровой службой)', d.rate],
    ['Компенсация, ₽', Math.round(d.remaining * d.rate * 100) / 100],
  ];
  for (const r of rows) ws.addRow(r);
  ws.addRow([]);
  ws.addRow(['Руководитель', d.headName ?? '']);
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}
