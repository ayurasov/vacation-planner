// Интеграция с корпоративным порталом линейки: статус и выгрузка отпусков (фаза 11).
// Аутентификация — глобальный JwtAuthGuard; sync-vacations дополнительно требует администратора.
import { Controller, Get, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ProblemException } from '../infra/problems';
import { PrismaService } from '../infra/prisma.service';
import { CurrentUser } from '../auth/guards';
import type { AccessClaims } from '../auth/token.service';
import { CorpPortalService } from './corp-portal.service';

@ApiTags('integrations')
@Controller('api/v1/integrations/corp-portal')
export class CorpPortalController {
  constructor(
    private readonly portal: CorpPortalService,
    private readonly prisma: PrismaService,
  ) {}

  @Get('status')
  @ApiOperation({ operationId: 'corpPortalStatus', summary: 'Интеграция с корпоративным порталом: настроены ли SSO и выгрузка отпусков' })
  status() {
    return { ssoConfigured: this.portal.ssoConfigured, vacationSyncConfigured: this.portal.vacationSyncConfigured };
  }

  @Post('sync-vacations')
  @HttpCode(200)
  @ApiOperation({ operationId: 'corpPortalSyncVacations', summary: 'Отправить согласованные отпуска в календарь корпоративного портала (администратор)' })
  async syncVacations(@CurrentUser() user: AccessClaims) {
    const me = await this.prisma.employee.findUnique({ where: { id: user.sub } });
    if (!me?.isAdmin) throw new ProblemException('auth/forbidden');
    try {
      return await this.portal.pushApprovedVacations();
    } catch (e) {
      throw new ProblemException('integration/unavailable', (e as Error).message);
    }
  }
}
