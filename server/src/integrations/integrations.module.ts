import { Module } from '@nestjs/common';
import { PrismaModule } from '../infra/prisma.module';
import { CorpPortalController } from './corp-portal.controller';
import { CorpPortalService } from './corp-portal.service';

@Module({
  imports: [PrismaModule],
  controllers: [CorpPortalController],
  providers: [CorpPortalService],
  exports: [CorpPortalService],
})
export class IntegrationsModule {}
