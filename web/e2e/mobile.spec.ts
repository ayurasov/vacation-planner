// e2e v1.2.0, эпик 7: телефон — «Мой отпуск» месяцем-календарём, а не лентой Ганта.
import { expect, test } from '@playwright/test';
import { ADMIN, login } from './helpers';

test('мобильный «Мой отпуск»: календарь месяца, навигация, заявка с выбранного дня', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, locale: 'ru-RU' });
  const page = await ctx.newPage();
  await login(page, ADMIN);
  await page.goto('/my');

  // На телефоне лента года скрыта, календарь месяца — виден
  const cal = page.locator('.mcal');
  await expect(cal).toBeVisible();
  await expect(page.locator('.year-strip')).toBeHidden();
  await expect(cal.locator('.mcal-title')).toContainText(String(new Date().getFullYear()));

  // Навигация по месяцам переходит через год
  for (let i = 0; i < 12; i++) await cal.getByRole('button', { name: 'Следующий месяц' }).click();
  await expect(cal.locator('.mcal-title')).toContainText(String(new Date().getFullYear() + 1));

  // Клик по свободному дню открывает заявку с этой даты
  await cal.getByRole('button', { name: 'Предыдущий месяц' }).click();
  const y = new Date().getFullYear() + 1;
  await cal.locator('.mc-day:not(.mc-out):not(.mc-approved):not(.mc-pending):not(.mc-maternity)').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('#v-start')).toHaveValue(new RegExp(`^${y}-`));
  await page.getByRole('button', { name: 'Отмена' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();

  // Баланс и кнопка заявки остаются под рукой
  await expect(page.getByRole('button', { name: 'Запланировать отпуск' })).toBeVisible();
  await ctx.close();
});
