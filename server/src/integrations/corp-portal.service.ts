import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../infra/prisma.service';

/**
 * Интеграция с корпоративным порталом линейки «По Делу» (фаза 11):
 *  - валидация SSO-токенов портала (вход по ?cp_sso=…);
 *  - отправка согласованных отпусков в календарь портала
 *    (POST /api/integrations/v1/vacations, идемпотентно по externalId).
 *
 * Настройка окружения:
 *   CORP_PORTAL_URL         http://192.168.2.129:4090
 *   CORP_PORTAL_SSO_KEY     ключ со скоупом sso.verify
 *   CORP_PORTAL_VACATION_KEY ключ со скоупом calendar.write
 */
@Injectable()
export class CorpPortalService {
  private readonly logger = new Logger(CorpPortalService.name);

  private get base(): string {
    return (process.env.CORP_PORTAL_URL ?? '').replace(/\/+$/, '');
  }

  get ssoConfigured(): boolean {
    return Boolean(this.base && process.env.CORP_PORTAL_SSO_KEY);
  }

  get vacationSyncConfigured(): boolean {
    return Boolean(this.base && process.env.CORP_PORTAL_VACATION_KEY);
  }

  /** Личность по SSO-токену; null — токен недействителен; throw — портал недоступен. */
  async validateSsoToken(token: string): Promise<PortalIdentity | null> {
    if (!this.ssoConfigured) {
      throw new Error('SSO через корпоративный портал не настроен (CORP_PORTAL_URL/CORP_PORTAL_SSO_KEY)');
    }
    const res = await fetch(`${this.base}/api/integrations/v1/sso/validate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.CORP_PORTAL_SSO_KEY}` },
      body: JSON.stringify({ token }),
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 401 || res.status === 403) return null;
    if (!res.ok) throw new Error(`Портал вернул ${res.status}`);
    const payload = (await res.json()) as PortalIdentity;
    const login = (payload.login ?? '').trim();
    return login ? { ...payload, login } : null;
  }

  /** Отправка согласованных отпусков в календарь портала. Возвращает счётчики. */
  async pushApprovedVacations(): Promise<{ sent: number; created: number; updated: number }> {
    if (!this.vacationSyncConfigured) {
      throw new Error('Синхронизация отпусков не настроена (CORP_PORTAL_URL/CORP_PORTAL_VACATION_KEY)');
    }
    const requests = await this.prisma.vacationRequest.findMany({
      where: { status: 'approved' },
      select: { id: true, startDate: true, endDate: true, employee: { select: { name: true } } },
      orderBy: { id: 'asc' },
    });
    if (requests.length === 0) return { sent: 0, created: 0, updated: 0 };

    const vacations = requests.map((r) => ({
      externalId: `vp-${r.id}`,
      employeeName: r.employee.name,
      startsOn: r.startDate.toISOString().slice(0, 10),
      endsOn: r.endDate.toISOString().slice(0, 10),
    }));
    const res = await fetch(`${this.base}/api/integrations/v1/vacations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${process.env.CORP_PORTAL_VACATION_KEY}` },
      body: JSON.stringify({ vacations }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Портал вернул ${res.status}`);
    const result = (await res.json()) as { created: number; updated: number };
    this.logger.log(`Отправлено отпусков: ${vacations.length} (создано ${result.created}, обновлено ${result.updated})`);
    return { sent: vacations.length, ...result };
  }

  constructor(private readonly prisma: PrismaService) {}
}

export interface PortalIdentity {
  login: string;
  displayName?: string;
  email?: string;
  role?: string;
}
