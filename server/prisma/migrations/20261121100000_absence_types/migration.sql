-- Виды отсутствий (v1.3.0, контракт одобрен владельцем): больничный, без содержания,
-- учебный, донорский. Добавляющее расширение enum — существующие значения не меняются.
ALTER TYPE "RequestType" ADD VALUE 'sick';
ALTER TYPE "RequestType" ADD VALUE 'unpaid';
ALTER TYPE "RequestType" ADD VALUE 'study';
ALTER TYPE "RequestType" ADD VALUE 'donor';
