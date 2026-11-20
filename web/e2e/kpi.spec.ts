// e2e v1.2.0, эпик 2: KPI-карточки графика ведут от цифры к людям;
// и фикс года баланса — заявка на следующий год не блокируется лимитом текущего.
import { expect, request, test } from '@playwright/test';
import { ADMIN, login } from './helpers';

const YEAR = new Date().getFullYear() + 1;
// Полный остаток 2026 (28/28 использовано), 2027 — чистый: до фикса кнопка была заблокирована
const EMPLOYEE = { login: 'polyakov.pa', password: 'Bi3mETZv' };

async function cancelOwnPending(who = EMPLOYEE): Promise<void> {
  const api = await request.newContext({ baseURL: process.env.E2E_API ?? 'http://127.0.0.1:8080' });
  const { accessToken } = await (await api.post('/api/v1/auth/login', { data: who })).json();
  const auth = { headers: { Authorization: `Bearer ${accessToken}` } };
  const { items } = await (await api.get(`/api/v1/vacation-requests?scope=mine&status=pending&per_page=50`, auth)).json();
  for (const it of items.filter((x: { start: string }) => x.start >= `${YEAR}-01-01`)) {
    await api.delete(`/api/v1/vacation-requests/${it.id}`, auth);
  }
  await api.dispose();
}

test('KPI-карточки графика фильтруют список, чип сбрасывает', async ({ page }) => {
  await login(page, ADMIN);
  await page.goto('/schedule');
  const inSelection = page.getByRole('button', { name: /в выборке/ }).locator('.stat-value');
  // карточка — внутри блока .stats: чип сброса имеет похожий aria-label
  const absentCard = page.locator('.stats').getByRole('button', { name: /в отпуске сегодня/ });
  await expect(inSelection).toBeVisible();
  const total = await inSelection.innerText();
  const absent = await absentCard.locator('.stat-value').innerText();

  // «в отпуске сегодня» → график показывает только этих людей
  await absentCard.click();
  await expect(page.locator('.quick-chip')).toContainText('в отпуске сегодня');
  await expect(absentCard).toHaveAttribute('aria-pressed', 'true');
  await expect(inSelection).toHaveText(absent.trim());

  // Чип сбрасывает фильтр
  await page.locator('.quick-chip').click();
  await expect(page.locator('.quick-chip')).toHaveCount(0);
  await expect(inSelection).toHaveText(total.trim());

  // Повторный клик по активной карточке тоже снимает фильтр
  await absentCard.click();
  await expect(page.locator('.quick-chip')).toBeVisible();
  await absentCard.click();
  await expect(page.locator('.quick-chip')).toHaveCount(0);
});

test('заявка на следующий год: остаток считается по году дат, а не году страницы', async ({ page }) => {
  await cancelOwnPending();
  await login(page, EMPLOYEE);
  await page.goto('/my');
  await page.getByRole('button', { name: 'Запланировать отпуск' }).click();
  await page.locator('#v-start').fill(`${YEAR}-10-04`);
  await page.locator('#v-end').fill(`${YEAR}-10-10`);
  // Подсказка с годом дат; до фикса здесь был запрет «не хватает дней» по пустому 2026
  await expect(page.getByText(`Останется после заявки (${YEAR})`)).toBeVisible();
  const created = page.waitForResponse((r) => r.url().includes('/api/v1/vacation-requests') && r.request().method() === 'POST' && r.status() === 201);
  await page.getByRole('button', { name: 'Отправить на согласование' }).click();
  expect((await created).status()).toBe(201);
  await cancelOwnPending();
});
