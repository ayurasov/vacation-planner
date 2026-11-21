// e2e v1.2.0, эпик 3: плотный график — отделы свёрнуты по умолчанию с полосой
// отсутствий, свёрнутость запоминается, развернуть/свернуть — одним кликом.
import { expect, test } from '@playwright/test';
import { ADMIN, login } from './helpers';

test('гант: отделы свёрнуты по умолчанию, состояние запоминается, всё сворачивается одним кликом', async ({ page }) => {
  await login(page, ADMIN);
  await page.goto('/schedule');
  const groups = page.locator('.g-group');
  await expect(groups.first()).toBeVisible();
  // Первый визит: плотный обзор — строки сотрудников скрыты, отделов видно несколько
  expect(await groups.count()).toBeGreaterThan(3);
  await expect(page.locator('.g-row')).toHaveCount(0);

  // Разворачиваем все — появляются строки сотрудников
  await page.getByRole('button', { name: 'Развернуть все' }).click();
  await expect(page.locator('.g-row').first()).toBeVisible();
  const rows = await page.locator('.g-row').count();
  expect(rows).toBeGreaterThan(5);

  // Свёрнутость переживает перезагрузку (localStorage, как и масштаб)
  await page.reload();
  await expect(page.locator('.g-row').first()).toBeVisible();

  // И сворачивается обратно одним кликом
  await page.getByRole('button', { name: 'Свернуть все' }).click();
  await expect(page.locator('.g-row')).toHaveCount(0);
  await expect(groups.first()).toBeVisible();
});
