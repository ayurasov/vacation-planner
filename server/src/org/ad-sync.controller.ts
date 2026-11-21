// AD-синхронизация (v1.3.0): план и применение. До настройки каталога — честный отказ 409;
// драйвер LDAP подключается отдельным решением по зависимостям (docs/decisions.md).
import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/guards';
import type { AccessClaims } from '../auth/token.service';
import { PrismaService } from '../infra/prisma.service';
import { ProblemException } from '../infra/problems';

@ApiTags('org')
@Controller('api/v1/org')
export class AdSyncController {
  constructor(private readonly prisma: PrismaService) {}

  @Post('ad-sync/preview')
  @HttpCode(200)
  @ApiOperation({ operationId: 'adSyncPreview', summary: 'План синхронизации с Active Directory — без записи' })
  async preview(@CurrentUser() user: AccessClaims, @Body() _body: Record<string, unknown>) {
    await this.assertAdmin(user);
    this.notConfigured();
  }

  @Post('ad-sync/apply')
  @HttpCode(200)
  @ApiOperation({ operationId: 'adSyncApply', summary: 'Применить синхронизацию с AD одной транзакцией' })
  async apply(@CurrentUser() user: AccessClaims, @Body() _body: Record<string, unknown>) {
    await this.assertAdmin(user);
    this.notConfigured();
  }

  private notConfigured(): never {
    const need = ['AD_URL', 'AD_BIND_DN', 'AD_PASSWORD', 'AD_BASE_DN'];
    const missing = need.filter((k) => !process.env[k]);
    throw new ProblemException('org/ad-not-configured',
      missing.length
        ? `Синхронизация не настроена: не задано ${missing.join(', ')}`
        : 'Драйвер каталога подключается решением по зависимостям (docs/decisions.md)');
  }

  private async assertAdmin(user: AccessClaims) {
    const me = await this.prisma.employee.findUnique({ where: { id: user.sub } });
    if (!me?.isAdmin) throw new ProblemException('auth/forbidden', 'Синхронизация — администратору');
  }
}
