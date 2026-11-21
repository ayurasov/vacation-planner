-- Срок жизни перенесённых дней отпуска (v1.3.0, заявка на контракт approved):
-- 0–24 месяцев с 1 января года; по умолчанию 12 — весь год, как было до настройки.
ALTER TABLE "org_settings" ADD COLUMN "carry_over_months" INTEGER NOT NULL DEFAULT 12;
