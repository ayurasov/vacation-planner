// Кадровый цикл v1.3.0: виды отсутствий (не расходуют дни), отзыв из отпуска (ст. 125),
// сгорание переноса (carryOverMonths + реестр), приказ Т-6, компенсация (ст. 127), AD-синк.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import ExcelJS from 'exceljs';
import { createTestApp, destroyTestApp, login, type TestApp } from './helpers';

let t: TestApp;
let adm: string;
let emp: string;
let hr: string;
let today: string;
let Y: number;
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
const plus = (iso: string, n: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const binary = (r: NodeJS.ReadableStream & { on: (e: string, cb: (c?: Buffer) => void) => void }, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  r.on('data', (c?: Buffer) => chunks.push(c!));
  r.on('end', () => cb(null, Buffer.concat(chunks)));
};

beforeAll(async () => {
  t = await createTestApp();
  adm = await login(t, t.admin);
  emp = await login(t, t.employee);
  hr = await login(t, t.hr);
  today = new Date().toISOString().slice(0, 10);
  Y = Number(today.slice(0, 4)) + 1;
});

afterAll(async () => {
  await destroyTestApp(t);
});

describe('виды отсутствий (v1.3.0)', () => {
  it('больничный создаётся поверх отпуска и не расходует дни', async () => {
    const vac = await t.http().post('/api/v1/vacation-requests').set(auth(emp)).send({ start: plus(today, 40), end: plus(today, 53) });
    expect(vac.status, JSON.stringify(vac.body)).toBe(201);
    await t.http().post(`/api/v1/vacation-requests/${vac.body.id}/approve`).set(auth(adm)).send({});

    const before = (await t.http().get(`/api/v1/employees/${t.employee.id}/balance?year=${Y}`).set(auth(emp))).body;
    const sick = await t.http().post('/api/v1/vacation-requests').set(auth(emp))
      .send({ start: plus(today, 42), end: plus(today, 48), type: 'sick', comment: 'листок нетрудоспособности №1' });
    expect(sick.status, JSON.stringify(sick.body)).toBe(201);
    expect(sick.body.type).toBe('sick');

    const after = (await t.http().get(`/api/v1/employees/${t.employee.id}/balance?year=${Y}`).set(auth(emp))).body;
    expect(after.used).toBe(before.used);
    expect(after.pending).toBe(before.pending);
  });

  it('неизвестный тип — 400', async () => {
    const res = await t.http().post('/api/v1/vacation-requests').set(auth(emp)).send({ start: plus(today, 60), end: plus(today, 66), type: 'sabbatical' });
    expect(res.status).toBe(400);
  });
});

describe('отзыв из отпуска (ст. 125 ТК РФ)', () => {
  it('кадровая служба сокращает согласованный отпуск; дни возвращаются; рядовому — 403', async () => {
    const start100 = new Date(Date.parse(`${plus(today, 100)}T00:00:00Z`));
    const vac = await t.prisma.vacationRequest.create({
      data: { employeeId: t.employee.id, startDate: start100, endDate: new Date(start100.getTime() + 20 * 86_400_000), createdBy: t.employee.id, status: 'approved' },
    });
    const id = vac.id;

    expect((await t.http().post(`/api/v1/vacation-requests/${id}/recall`).set(auth(emp)).send({ from: plus(today, 110), comment: 'производственная необходимость' })).status).toBe(403);

    const res = await t.http().post(`/api/v1/vacation-requests/${id}/recall`).set(auth(hr))
      .send({ from: plus(today, 110), comment: 'согласие сотрудника получено письменно' });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.end).toBe(plus(today, 109));
    // История — через GET (в ответе mутации только карточка заявки)
    const full = await t.http().get(`/api/v1/vacation-requests/${id}`).set(auth(adm));
    expect(full.body.history.at(-1).action).toBe('recalled');
  });
});

describe('сгорание переноса (carryOverMonths)', () => {
  it('после срока перенос не даёт дней; реестр показывает сгорание', async () => {
    // Свежий сотрудник без отпусков: чистое сравнение до/после срока
    const dept = await t.prisma.department.findFirstOrThrow();
    const u = await t.prisma.employee.create({
      data: { login: 'carry.burn', passwordHash: 'x', name: 'Переносов Пётр Петрович', deptId: dept.id, plannedDays: 28, carryOver: 10 },
    });
    const y = Number(today.slice(0, 4));
    const get = () => t.http().get(`/api/v1/employees/${u.id}/balance?year=${y}`).set(auth(hr));

    expect((await get()).body.entitlement).toBe(38); // перенос ещё действует (по умолчанию 12 месяцев)
    await t.prisma.orgSettings.update({ where: { id: 1 }, data: { carryOverMonths: 3 } });
    const b = (await get()).body;
    expect(b.carryOverMonths).toBe(3);
    expect(b.entitlement).toBe(28); // срок истёк — перенос сгорел
    expect(b.carryOverExpired).toBe(true);

    const reg = (await t.http().get(`/api/v1/analytics/carry-over?year=${y}`).set(auth(hr))).body;
    expect(reg.carryOverMonths).toBe(3);
    const row = reg.items.find((i: { employee: number }) => i.employee === u.id);
    expect(row).toBeTruthy();
    expect(row.burns).toBe(10);

    expect((await t.http().get(`/api/v1/analytics/carry-over?year=${y}`).set(auth(emp))).status).toBe(403);

    // XLSX реестра — той же аудитории, формой Excel с итогами
    const x = await t.http().get(`/api/v1/reports/carry-over?year=${y}`).set(auth(hr)).buffer(true).parse(binary);
    expect(x.status, String(x.body)).toBe(200);
    expect(x.headers['content-type']).toMatch(/spreadsheetml/);
    expect((await t.http().get(`/api/v1/reports/carry-over?year=${y}`).set(auth(emp))).status).toBe(403);
    await t.prisma.orgSettings.update({ where: { id: 1 }, data: { carryOverMonths: 12 } });
    await t.prisma.employee.delete({ where: { id: u.id } });
  });
});

describe('приказ Т-6 и компенсация (ст. 127)', () => {
  it('Т-6 по согласованной заявке — XLSX формы', async () => {
    const vac = await t.http().post('/api/v1/vacation-requests').set(auth(adm)).send({ employee: t.employee.id, start: plus(today, 200), end: plus(today, 213) });
    const res = await t.http().get(`/api/v1/reports/t6?request=${vac.body.id}`).set(auth(hr)).buffer(true).parse(binary);
    expect(res.status, String(res.body)).toBe(200);
    expect(res.headers['content-type']).toMatch(/spreadsheetml/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(ws.getCell('A1').value ?? ws.getCell('G1').value).toBeTruthy();
    expect((await t.http().get(`/api/v1/reports/t6?request=${vac.body.id}`).set(auth(emp))).status).toBe(403);
  });

  it('компенсация — XLSX с расчётом; rate обязателен', async () => {
    expect((await t.http().get(`/api/v1/reports/compensation?employee=${t.employee.id}`).set(auth(hr))).status).toBe(400);
    const res = await t.http().get(`/api/v1/reports/compensation?employee=${t.employee.id}&rate=1500.50`).set(auth(hr)).buffer(true).parse(binary);
    expect(res.status, String(res.body)).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(JSON.stringify(ws.getSheetValues())).toContain('Компенсация');
  });
});

describe('AD-синхронизация', () => {
  it('без настройки каталога — понятный 409; не администратору — 403', async () => {
    // Свежий вход: у долгоживущего токена после XLSX-выгрузок supertest-агент портит пустое тело
    const fresh = await login(t, t.admin);
    const res = await t.http().post('/api/v1/org/ad-sync/preview').set(auth(fresh)).send({});
    expect(res.status, JSON.stringify(res.body)).toBe(409);
    expect(res.body.type).toMatch(/ad-not-configured/);
    const denied = await t.http().post('/api/v1/org/ad-sync/preview').set(auth(hr)).send({});
    expect(denied.status).toBe(403);
  });
});
