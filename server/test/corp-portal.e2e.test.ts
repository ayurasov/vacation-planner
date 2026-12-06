// SSO-вход по одноразовому токену корпоративного портала линейки (v1.4.2, фаза 11):
// портал подменён локальным заглушечным сервером — проверяется контракт обмена
// (Bearer-ключ, тело {token}, ответ {login,…}) и поведение на отказы.
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, destroyTestApp, type TestApp } from './helpers';

describe('POST /api/v1/auth/portal-sso', () => {
  let t: TestApp;
  let stub: Server;

  /** Заглушка портала: ключ cp-test-key; токены good/unknown → личности, прочее — 403. */
  beforeAll(async () => {
    t = await createTestApp();
    stub = createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (req.headers.authorization !== 'Bearer cp-test-key') {
          res.writeHead(401).end();
          return;
        }
        const token = (JSON.parse(body || '{}') as { token?: string }).token;
        const identity = token === 'good' ? { login: t.employee.login, displayName: 'Сотрудник Тестовый' }
          : token === 'unknown' ? { login: 'nobody.here' } : null;
        if (!identity) {
          res.writeHead(403).end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(identity));
      });
    });
    await new Promise<void>((r) => stub.listen(0, '127.0.0.1', r));
    const { port } = stub.address() as { port: number };
    process.env.CORP_PORTAL_URL = `http://127.0.0.1:${port}`;
    process.env.CORP_PORTAL_SSO_KEY = 'cp-test-key';
  });

  afterAll(async () => {
    delete process.env.CORP_PORTAL_URL;
    delete process.env.CORP_PORTAL_SSO_KEY;
    await new Promise<void>((r) => stub.close(() => r()));
    await destroyTestApp(t);
  });

  it('валидный токен — сессия как при входе по паролю: access в теле, refresh в cookie', async () => {
    const res = await t.http().post('/api/v1/auth/portal-sso').send({ token: 'good' });
    expect(res.status).toBe(200);
    expect(typeof res.body.accessToken).toBe('string');
    expect(res.body.user.employee.login).toBe(t.employee.login);
    // access-токен работает, сессия — метод oidc (журнал входов)
    const me = await t.http().get('/api/v1/auth/me').set('Authorization', `Bearer ${res.body.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.employee.id).toBe(t.employee.id);
    const events = await t.prisma.loginEvent.findMany({ where: { employeeId: t.employee.id }, orderBy: { id: 'desc' }, take: 1 });
    expect(events[0]?.method).toBe('oidc');
    expect(events[0]?.result).toBe('sso_success');
    const cookie = (res.headers['set-cookie'] ?? []).join(';');
    expect(cookie).toContain('vp_refresh=');
  });

  it('отвергнутый порталом токен — 403, сессия не выдаётся', async () => {
    const res = await t.http().post('/api/v1/auth/portal-sso').send({ token: 'rejected' });
    expect(res.status).toBe(403);
    expect(String(res.body.type)).toMatch(/auth\/forbidden$/);
    expect((res.headers['set-cookie'] ?? []).join(';')).not.toContain('vp_refresh=');
  });

  it('логин, которого нет среди сотрудников, — 403 без автосоздания', async () => {
    const res = await t.http().post('/api/v1/auth/portal-sso').send({ token: 'unknown' });
    expect(res.status).toBe(403);
    expect(await t.prisma.employee.findFirst({ where: { login: 'nobody.here' } })).toBeNull();
  });

  it('портал недоступен — 503 auth/sso-unavailable', async () => {
    const saved = process.env.CORP_PORTAL_URL;
    process.env.CORP_PORTAL_URL = 'http://127.0.0.1:9'; // закрытый порт
    const res = await t.http().post('/api/v1/auth/portal-sso').send({ token: 'good' });
    process.env.CORP_PORTAL_URL = saved;
    expect(res.status).toBe(503);
    expect(String(res.body.type)).toMatch(/auth\/sso-unavailable$/);
  });
});
