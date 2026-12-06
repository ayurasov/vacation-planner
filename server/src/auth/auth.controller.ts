import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import { AllowedBeforePasswordChange, CurrentUser, Public } from './guards';
import { LoginRateLimitGuard } from './rate-limit';
import { AuthService } from './auth.service';
import { clientInfo } from './client-info';
import { CorpPortalService } from '../integrations/corp-portal.service';
import { ProblemException } from '../infra/problems';
import type { AccessClaims } from './token.service';

export class LoginDto {
  @IsString() @IsNotEmpty() @MaxLength(64)
    login!: string;

  @IsString() @IsNotEmpty() @MaxLength(128)
    password!: string;
}

/** Одноразовый токен корпоративного портала (?cp_sso=…, 60 секунд). */
export class PortalSsoDto {
  @IsString() @IsNotEmpty() @MaxLength(512)
    token!: string;
}

export class PreferencesDto {
  @IsBoolean()
    emailNotifications!: boolean;
}

export class ChangePasswordDto {
  @IsString()
    oldPassword!: string;

  @IsString() @MinLength(8) @MaxLength(128)
    newPassword!: string;
}

export const REFRESH_COOKIE = 'vp_refresh';

export function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(REFRESH_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/api/v1/auth',
    expires: expiresAt,
  });
}

@ApiTags('auth')
@Controller('api/v1/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly corpPortal: CorpPortalService,
  ) {}

  @Public()
  @UseGuards(LoginRateLimitGuard)
  @Post('login')
  @HttpCode(200)
  @ApiOperation({ operationId: 'login', summary: 'Вход по логину и паролю' })
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.login(dto.login, dto.password, clientInfo(req));
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    return {
      accessToken: result.accessToken,
      expiresAt: result.expiresAt.toISOString(),
      user: this.toMe(result.user, await this.auth.canApprove(result.user.id)),
    };
  }

  /**
   * Вход по одноразовому токену корпоративного портала линейки (?cp_sso=…, фаза 11):
   * токен проверяется на портале ключом продукта, сотрудник ищется по логину без
   * автосоздания — реестр сотрудников ведёт кадровая служба (как в OIDC-входе).
   */
  @Public()
  @UseGuards(LoginRateLimitGuard)
  @Post('portal-sso')
  @HttpCode(200)
  @ApiOperation({ operationId: 'portalSso', summary: 'Вход по SSO-токену корпоративного портала' })
  async portalSso(@Body() dto: PortalSsoDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    let identity: Awaited<ReturnType<CorpPortalService['validateSsoToken']>>;
    try {
      identity = await this.corpPortal.validateSsoToken(dto.token);
    } catch (e) {
      throw new ProblemException('auth/sso-unavailable', (e as Error).message);
    }
    const result = identity ? await this.auth.loginByLogin(identity.login, clientInfo(req)) : null;
    if (!result) {
      throw new ProblemException('auth/forbidden', 'Сотрудник не найден или уволен — обратитесь в кадровую службу');
    }
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    return {
      accessToken: result.accessToken,
      expiresAt: result.expiresAt.toISOString(),
      user: this.toMe(result.user, await this.auth.canApprove(result.user.id)),
    };
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  @ApiOperation({ operationId: 'refresh', summary: 'Обновление пары токенов' })
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const token = (req.cookies?.[REFRESH_COOKIE] as string) ?? '';
    const result = await this.auth.refresh(token, clientInfo(req));
    setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    return { accessToken: result.accessToken, expiresAt: result.expiresAt.toISOString() };
  }

  @Post('logout')
  @HttpCode(204)
  @AllowedBeforePasswordChange()
  @ApiOperation({ operationId: 'logout', summary: 'Завершить сессию' })
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE] as string | undefined);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  }

  @Get('me')
  @AllowedBeforePasswordChange()
  @ApiOperation({ operationId: 'getMe', summary: 'Текущий пользователь и его права' })
  async me(@CurrentUser() user: { sub: number }) {
    const me = await this.auth.me(user.sub);
    return this.toMe(me, await this.auth.canApprove(me.id));
  }

  @Patch('me')
  @ApiOperation({ operationId: 'updateMyPreferences', summary: 'Личные настройки: письма о заявках' })
  async updateMe(@CurrentUser() user: { sub: number }, @Body() dto: PreferencesDto) {
    const me = await this.auth.setPreferences(user.sub, dto.emailNotifications);
    return this.toMe(me, await this.auth.canApprove(me.id));
  }

  @Post('password')
  @HttpCode(204)
  @AllowedBeforePasswordChange()
  @ApiOperation({ operationId: 'changeOwnPassword', summary: 'Смена своего пароля' })
  async changePassword(
    @CurrentUser() user: { sub: number },
      @Body() dto: ChangePasswordDto,
      @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.changeOwnPassword(user.sub, dto.oldPassword, dto.newPassword);
    res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  }

  @Public()
  @Get('password-policy')
  @ApiOperation({ operationId: 'getPasswordPolicy', summary: 'Требования к паролю: минимальная длина (для форм смены пароля)' })
  passwordPolicy() {
    return this.auth.passwordPolicy();
  }

  @Get('sessions')
  @ApiOperation({ operationId: 'listMySessions', summary: 'Мои активные сеансы' })
  async sessions(@CurrentUser() user: AccessClaims) {
    return { items: await this.auth.sessions(user.sub, user.sid) };
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiOperation({ operationId: 'revokeMySession', summary: 'Завершить свой сеанс; текущий — как выход' })
  async revokeSession(
    @CurrentUser() user: AccessClaims,
      @Param('id', new ParseUUIDPipe()) id: string,
      @Res({ passthrough: true }) res: Response,
  ) {
    await this.auth.revokeSession(user.sub, id);
    if (id === user.sid) res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
  }

  @Post('sessions/revoke-others')
  @HttpCode(200)
  @ApiOperation({ operationId: 'revokeOtherSessions', summary: 'Завершить все свои сеансы, кроме текущего' })
  async revokeOthers(@CurrentUser() user: AccessClaims) {
    return { revoked: await this.auth.revokeSessions(user.sub, { except: user.sid }) };
  }

  private toMe(e: { id: number; name: string; login: string; position: string | null; email: string | null; emailNotifications: boolean; role: string; isAdmin: boolean; isHr: boolean; empType: string; deptId: number | null; projectId: number | null; managerId: number | null; plannedDays: number; carryOver: number; mustChangePassword: boolean; subordinates: number[] }, approvals: boolean) {
    return {
      employee: {
        id: e.id, name: e.name, login: e.login, email: e.email, emailNotifications: e.emailNotifications,
        position: e.position, deptId: e.deptId,
        projectId: e.projectId, managerId: e.managerId, role: e.role, isAdmin: e.isAdmin, isHr: e.isHr,
        empType: e.empType, plannedDays: e.plannedDays, carryOver: e.carryOver,
        // Пароль выдан при создании или сбросе: интерфейс сразу ведёт на смену (v0.6.0)
        mustChangePassword: e.mustChangePassword,
      },
      permissions: {
        approveSubordinates: e.subordinates,
        // Есть что согласовывать: команда (и сотрудники руководимого отдела без руководителя),
        // замещение руководителя, эскалированные заявки — раздел «Заявки» (v0.6.0)
        approvals: approvals || e.subordinates.length > 0,
        isAdmin: e.isAdmin,
        isHr: e.isHr,
        // кадровые операции: сотрудники, оргструктура, календарь, импорт, выгрузки, аудит
        manageStaff: e.isAdmin || e.isHr,
        manageDirectories: e.isAdmin || e.isHr,
        manageSettings: e.isAdmin,
      },
    };
  }
}
