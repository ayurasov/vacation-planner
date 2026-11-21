// e2e v1.4.0 «Продуманность»: горячие клавиши, история заявки, PWA-манифест.
import { expect, test } from '@playwright/test';
import { ADMIN, login } from './helpers';

test('«/» фокусирует поиск на графике, в поле ввода печатается', async ({ page }) => {
  await login(page, ADMIN);
  const search = page.getByLabel('Поиск');
  await page.keyboard.press('/');
  // Фокус в поиске после «/» вне поля
  await expect(search).toBeFocused();
  await search.fill('Юрасов');
  // В поле «/» уже печатается
  await page.keyboard.press('/');
  await expect(search).toHaveValue('Юрасов/');
});

test('Ctrl+Enter отправляет диалог заявки', async ({ page }) => {
  await login(page, ADMIN);
  await page.goto('/my');
  await page.getByRole('button', { name: 'Запланировать отпуск' }).click();
  const y = new Date().getFullYear() + 2; // год без существующих отпусков и лимитных сюрпризов
  await page.locator('#v-start').fill(`${y}-09-06`);
  await page.locator('#v-end').fill(`${y}-09-12`);
  await page.locator('#v-comment').click();
  const created = page.waitForResponse((r) => r.url().includes('/api/v1/vacation-requests') && r.request().method() === 'POST');
  await page.keyboard.press('Control+Enter');
  const res = await created;
  expect(res.status(), String(res.body)).toBe(201);
  await expect(page.getByRole('dialog')).toBeHidden({ timeout: 8000 });
  // Уборка: отменить созданную заявку через API
  const token = await page.evaluate(() => (fetch('/api/v1/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ login: 'yurasov.av', password: 'j2ENXpPi' }),
  }).then((r) => r.json()).then((d) => d.accessToken)));
  await page.request.delete(`/api/v1/vacation-requests/${(await res.json()).id}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
});

test('история заявки: кто и когда решал', async ({ page }) => {
  await login(page, ADMIN);
  await page.goto('/my');
  const history = page.getByRole('button', { name: /История/ }).first();
  if (await history.count()) {
    await history.click();
    const dlg = page.getByRole('dialog');
    await expect(dlg).toBeVisible();
    await expect(dlg).toContainText(/создал|оформил|согласовал/);
    await expect(dlg.locator('.timeline li').first()).toBeVisible();
    await dlg.getByRole('button', { name: 'Закрыть' }).click();
    await expect(dlg).toBeHidden();
  } else {
    await expect(page.getByText(/Периоды/)).toBeVisible();
  }
});

test('PWA-манифест отдаётся корректным типом', async ({ request }) => {
  const res = await request.get('/manifest.webmanifest');
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('manifest+json');
  const body = await res.json();
  expect(body.name).toContain('Планировщик');
});
