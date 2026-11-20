// e2e согласования (v0.6.0): замещение руководителя на время отсутствия.
import { expect, request, test } from '@playwright/test';

const MANAGER = { login: 'vachaeva.ta', password: 'tHWCHX5c' };
const DEPUTY = { login: 'budylina.sb', password: 'iXAsTk8P', surname: 'Будылина' };

async function signIn(page: import('@playwright/test').Page, who: { login: string; password: string }): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('Логин').fill(who.login);
  await page.getByLabel('Пароль', { exact: true }).fill(who.password);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'График отпусков' })).toBeVisible();
}

test('замещение: руководитель передаёт согласование, заместитель видит раздел «Заявки», руководитель отменяет', async ({ browser }) => {
  const mgrCtx = await browser.newContext();
  const mgr = await mgrCtx.newPage();
  await signIn(mgr, MANAGER);
  await mgr.goto('/settings');
  const card = mgr.getByRole('region', { name: 'Замещение на время отсутствия' });
  await card.getByLabel('Заместитель').fill(DEPUTY.surname);
  await card.getByRole('option').first().getByRole('button').click();
  await card.getByRole('button', { name: 'Передать согласование' }).click();
  await expect(mgr.locator('.toast').last()).toContainText('Согласование передано');
  await expect(card.getByText('действует')).toBeVisible();

  const depCtx = await browser.newContext();
  const dep = await depCtx.newPage();
  try {
    await signIn(dep, DEPUTY);
    const menu = dep.getByRole('complementary', { name: 'Главное меню' });
    await menu.getByRole('link', { name: /Заявки/ }).click();
    await expect(dep.locator('.banner-info')).toContainText('Вы замещаете');
  } finally {
    await card.getByRole('button', { name: /Отменить замещение/ }).click();
    await mgr.getByRole('dialog').getByRole('button', { name: 'Отменить замещение' }).click();
    await expect(mgr.locator('.toast').last()).toContainText('Замещение отменено');
    await depCtx.close();
    await mgrCtx.close();
  }
});

// ── v1.2.0, эпик 1 «Согласование под нагрузкой» ──────────────────────────────
// Сотрудник и руководитель из демо-данных; отдел без отпусков в следующем году,
// у сотрудника — пустой баланс (дни не мешают созданию заявок). Перед прогоном
// следы прошлых прогонов стирает администратор: чужие ожидающие и согласованные
// заявки сотрудника удаляются через API — даты теста фиксированы.
import { fmtRange } from '../src/lib/dates';

const MANAGER2 = { login: 'ustimova.ma', password: '4WsysQEC' };
const EMPLOYEE = { login: 'agafonov.dk', password: 'CDd2sBgw', surname: 'Агафонов' };
const ADMIN_API = { login: 'yurasov.av', password: 'j2ENXpPi' };
const YEAR = new Date().getFullYear() + 1;
const A = { start: `${YEAR}-04-06`, end: `${YEAR}-04-12` };
const B = { start: `${YEAR}-08-03`, end: `${YEAR}-08-09` };
const C = { start: `${YEAR}-06-08`, end: `${YEAR}-06-14` }; // для отклонения

/**
 * Стереть все заявки следующего года (ожидающие и согласованные) — прогон на живом
 * стенде идемпотентен. В демо-данных отпусков следующего года нет: всё, что там
 * лежит, — следы прошлых прогонов e2e, они и мешают фиксированным датам теста.
 */
async function resetEmployeeRequests(): Promise<void> {
  const api = await request.newContext({ baseURL: process.env.E2E_API ?? 'http://127.0.0.1:8080' });
  const adminLogin = await api.post('/api/v1/auth/login', { data: { login: ADMIN_API.login, password: ADMIN_API.password } });
  const auth = { headers: { Authorization: `Bearer ${(await adminLogin.json()).accessToken}` } };
  // Ожидающие тестового сотрудника — все, включая демо-заявку сида (декабрь):
  // карточка с пересечениями ломает ожидания «без пересечений»
  const empLogin = await api.post('/api/v1/auth/login', { data: { login: EMPLOYEE.login, password: EMPLOYEE.password } });
  const me = await (await api.get('/api/v1/auth/me', { headers: { Authorization: `Bearer ${(await empLogin.json()).accessToken}` } })).json() as { employee: { id: number } };
  const mine = await api.get(`/api/v1/vacation-requests?scope=all&status=pending&employee=${me.employee.id}&per_page=100`, auth);
  for (const it of ((await mine.json()) as { items: Array<{ id: number; pendingDeletion: boolean }> }).items) {
    if (it.pendingDeletion) await api.post(`/api/v1/vacation-requests/${it.id}/approve`, { ...auth, data: {} });
    else await api.delete(`/api/v1/vacation-requests/${it.id}`, auth);
  }
  // Жизненный цикл удаления: DELETE согласованной — это «запрос удаления»
  // (pendingDeletion); такую заявку нельзя удалить повторно — только согласовать
  // удаление. Поэтому: согласованные → DELETE, ожидающие → approve (для
  // pendingDeletion) или DELETE (обычная отмена). Повторяем до полной чистоты.
  for (let round = 0; round < 4; round++) {
    let left = 0;
    for (const status of ['approved', 'pending'] as const) {
      for (let page = 1; page <= 10; page++) {
        const list = await api.get(`/api/v1/vacation-requests?scope=all&status=${status}&page=${page}&per_page=100`, auth);
        const { items } = (await list.json()) as { items: Array<{ id: number; start: string; pendingDeletion: boolean }> };
        const nextYear = items.filter((x) => x.start >= `${YEAR}-01-01`);
        if (!nextYear.length) break;
        left += nextYear.length;
        for (const it of nextYear) {
          if (it.pendingDeletion) await api.post(`/api/v1/vacation-requests/${it.id}/approve`, { ...auth, data: {} });
          else await api.delete(`/api/v1/vacation-requests/${it.id}`, auth);
        }
      }
    }
    if (!left) break;
  }
  await api.dispose();
}

/** Создать заявку через диалог «Мой отпуск» — заодно проверяется и форма. */
async function createRequest(page: import('@playwright/test').Page, start: string, end: string, comment: string): Promise<void> {
  await page.goto('/my');
  await page.getByRole('button', { name: 'Запланировать отпуск' }).click();
  await page.locator('#v-start').fill(start);
  await page.locator('#v-end').fill(end);
  await page.locator('#v-comment').fill(comment);
  // Ответ API надёжнее тоста (живёт 4 с): 201 — заявка создана
  const created = page.waitForResponse((r) => r.url().includes('/api/v1/vacation-requests') && r.request().method() === 'POST' && r.status() === 201);
  await page.getByRole('button', { name: 'Отправить на согласование' }).click();
  expect((await created).status()).toBe(201);
  await expect(page.getByRole('dialog')).toBeHidden();
}

test('массовое согласование: заявки без пересечений согласуются за три действия, в карточке виден баланс', async ({ browser }) => {
  await resetEmployeeRequests();
  const empCtx = await browser.newContext();
  const emp = await empCtx.newPage();
  await signIn(emp, EMPLOYEE);
  await createRequest(emp, A.start, A.end, 'массовое согласование: апрель');
  await createRequest(emp, B.start, B.end, 'массовое согласование: август');
  await empCtx.close();

  const mgrCtx = await browser.newContext();
  const mgr = await mgrCtx.newPage();
  await signIn(mgr, MANAGER2);
  await mgr.goto('/approvals');
  const card = mgr.locator('article.request', { hasText: EMPLOYEE.surname }).first();
  await expect(card).toContainText(fmtRange(A.start, A.end));
  // Контекст решения: баланс года с остатком и ожидающими днями
  await expect(card).toContainText(`Баланс ${YEAR}`);
  await expect(card).toContainText('доступно');
  await expect(card).toContainText('на согласовании');

  // Три действия: выбрать без пересечений → согласовать выбранные → подтвердить
  await mgr.getByRole('button', { name: /Выбрать без пересечений/ }).click();
  const april = mgr.locator('article.request', { hasText: fmtRange(A.start, A.end) });
  const august = mgr.locator('article.request', { hasText: fmtRange(B.start, B.end) });
  await expect(april.locator('.mass-check')).toBeChecked();
  await expect(august.locator('.mass-check')).toBeChecked();
  await mgr.getByRole('button', { name: /Согласовать выбранные/ }).click();
  await mgr.getByRole('dialog').getByRole('button', { name: 'Согласовать' }).click();
  await expect(mgr.locator('.toast').last()).toContainText('Согласовано: 2');
  // Карточки сотрудника покинули очередь
  await expect(mgr.locator('article.request', { hasText: EMPLOYEE.surname })).toHaveCount(0);
  await mgrCtx.close();
});

test('отклонение: причина выбирается шаблоном в один клик', async ({ browser }) => {
  await resetEmployeeRequests();
  const empCtx = await browser.newContext();
  const emp = await empCtx.newPage();
  await signIn(emp, EMPLOYEE);
  await createRequest(emp, C.start, C.end, 'шаблон отказа');
  await empCtx.close();

  const mgrCtx = await browser.newContext();
  const mgr = await mgrCtx.newPage();
  await signIn(mgr, MANAGER2);
  await mgr.goto('/approvals');
  const card = mgr.locator('article.request', { hasText: EMPLOYEE.surname }).first();
  await card.getByRole('button', { name: 'Отклонить' }).click();
  const dialog = mgr.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Пик нагрузки отдела в эти даты' }).click();
  await expect(dialog.locator('#confirm-comment')).toHaveValue('Пик нагрузки отдела в эти даты');
  await dialog.getByRole('button', { name: 'Отклонить' }).click();
  await expect(mgr.locator('.toast').last()).toContainText('Заявка отклонена');
  await expect(mgr.locator('article.request', { hasText: EMPLOYEE.surname })).toHaveCount(0);
  await mgrCtx.close();
});
