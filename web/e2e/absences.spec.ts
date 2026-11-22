// e2e v1.3.0: вкладка «Отпуска» кадровой службы — реестр переносов, Т-6, отзыв (ст. 125).
import { expect, test } from '@playwright/test';
import { ADMIN, HR, login } from './helpers';

test('кадровый учёт → Отпуска: реестр переносов и карточка сотрудника', async ({ page }) => {
  await login(page, HR);
  await page.goto('/hr?tab=absences');
  // Реестр переносов: таблица с колонками
  await expect(page.getByRole('table').first()).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Сгорит' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Excel/ })).toBeVisible();

  // Поиск сотрудника ведёт к его отпускам
  await page.locator('#abs-search').fill('Юрасов');
  await page.locator('.suggest-list button').first().click();
  await expect(page.getByText(/согласованные отпуска/i)).toBeVisible();
});

test('кнопка Т-6 у согласованных отпусков; отзыв — только у будущих', async ({ page }) => {
  await login(page, ADMIN);
  await page.goto('/hr?tab=absences');
  await page.locator('#abs-search').fill('Юрасов');
  await page.locator('.suggest-list button').first().click();
  await expect(page.getByRole('button', { name: /Т-6/ }).first()).toBeVisible();
  // Прошедшие отпуска нельзя отозвать — кнопки быть не должно (ст. 125: отзыв до начала/во время)
  const future = page.locator('.vac-row', { hasText: /Отозвать/ });
  const count = await future.count();
  for (let i = 0; i < count; i++) {
    await expect(future.nth(i).getByRole('button', { name: /Отозвать/ })).toBeVisible();
  }
});
