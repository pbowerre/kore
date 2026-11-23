import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UseGuards,
  Headers,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
import { PolygonChainService } from '../chain/polygon-chain.service';
import { PrismaService } from '../prisma/prisma.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { OwnershipGuard } from './guards/ownership.guard';
import { Roles } from './decorators/roles.decorator';
import {
  REFRESH_COOKIE_NAME,
  getRefreshCookieOptions,
  getRefreshCookieClearOptions,
} from './token.service';
import { Throttle } from '@nestjs/throttler';
import { ParseObjectIdPipe } from '../common/pipes/parse-object-id.pipe';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import {
  SignupSchema,
  SignupDto,
  LoginSchema,
  LoginDto,
  RefreshSchema,
  RefreshDto,
  LogoutSchema,
  LogoutDto,
  UpdateModeSchema,
  UpdateModeDto,
  UpdatePlanSchema,
  UpdatePlanDto,
  DepositSchema,
  DepositDto,
  WithdrawSchema,
  WithdrawDto,
  AdminUpdateUserSchema,
  AdminUpdateUserDto,
  ConnectWalletSchema,
  ConnectWalletDto,
} from './dto/auth.dto';

@Controller()
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly polygonChainService: PolygonChainService,
    private readonly prisma: PrismaService,
  ) {}

  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post(['auth/signup', 'auth/register'])
  @HttpCode(HttpStatus.CREATED)
  async signup(
    @Body(new ZodValidationPipe(SignupSchema)) body: SignupDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.signup(body.name, body.email, body.password, body.plan);
    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());
    return {
      success: true,
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginSchema)) body: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.authService.login(body.email, body.password);
    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());
    return {
      success: true,
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Throttle({ default: { limit: 60, ttl: 60000 } })
  @Post('auth/refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(RefreshSchema)) body?: RefreshDto,
  ) {
    if (process.env.COOKIE_CROSS_SITE === 'true') {
      const originHeader = req.headers.origin;
      const refererHeader = req.headers.referer;
      let requestOrigin = originHeader;
      if (!requestOrigin && refererHeader) {
        try {
          requestOrigin = new URL(refererHeader).origin;
        } catch {}
      }

      const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000')
        .split(',')
        .map((s) => s.trim());

      const isAllowed =
        requestOrigin && (allowedOrigins.includes('*') || allowedOrigins.includes(requestOrigin));
      if (!isAllowed) {
        throw new ForbiddenException('Cross-site origin not allowed for token refresh');
      }
    }

    const token = req.cookies?.[REFRESH_COOKIE_NAME] || body?.refreshToken;
    if (!token) {
      throw new UnauthorizedException('Refresh token missing.');
    }
    const result = await this.authService.refresh(token);
    res.cookie(REFRESH_COOKIE_NAME, result.refreshToken, getRefreshCookieOptions());
    return {
      success: true,
      accessToken: result.accessToken,
      user: result.user,
    };
  }

  @Post('auth/logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body(new ZodValidationPipe(LogoutSchema)) body?: LogoutDto,
  ) {
    if (process.env.COOKIE_CROSS_SITE === 'true') {
      const originHeader = req.headers.origin;
      const refererHeader = req.headers.referer;
      let requestOrigin = originHeader;
      if (!requestOrigin && refererHeader) {
        try {
          requestOrigin = new URL(refererHeader).origin;
        } catch {}
      }

      const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000')
        .split(',')
        .map((s) => s.trim());

      const isAllowed =
        requestOrigin && (allowedOrigins.includes('*') || allowedOrigins.includes(requestOrigin));
      if (!isAllowed) {
        throw new ForbiddenException('Cross-site origin not allowed for logout');
      }
    }

    const token = req.cookies?.[REFRESH_COOKIE_NAME] || body?.refreshToken;
    await this.authService.logout(token);
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieClearOptions());
    return { success: true, message: 'Logged out successfully.' };
  }

  private assertOwnership(id: string, req?: any) {
    if (!req || typeof req !== 'object' || !req.user) {
      return;
    }
    const callerId = req.user.id || req.user.sub;
    const isAdmin = req.user.role === 'ADMIN';
    if (!isAdmin && id !== callerId) {
      throw new ForbiddenException(`Forbidden: caller ${callerId} cannot access resources of user ${id}.`);
    }
  }

  @UseGuards(JwtAuthGuard)
  @Get('auth/me')
  async me(@Req() req: any) {
    return this.authService.me(req.user.sub);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Patch('users/:id/mode')
  async updateMode(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body(new ZodValidationPipe(UpdateModeSchema)) body: UpdateModeDto,
    @Req() req?: any,
  ) {
    this.assertOwnership(id, req);
    return this.authService.updateMode(id, body.mode);
  }

  @UseGuards(JwtAuthGuard)
  @Patch('auth/wallet')
  async patchAuthWallet(
    @Req() req: any,
    @Body(new ZodValidationPipe(ConnectWalletSchema)) body: ConnectWalletDto,
  ) {
    const callerId = req.user.id || req.user.sub;
    return this.authService.updateWallet(callerId, body.address);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Patch(['users/:id/wallet', 'users/:id/connect-wallet'])
  async updateWallet(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body(new ZodValidationPipe(ConnectWalletSchema)) body: ConnectWalletDto,
    @Req() req?: any,
  ) {
    this.assertOwnership(id, req);
    return this.authService.updateWallet(id, body.address);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post(['users/:id/wallet', 'users/:id/connect-wallet'])
  async connectWallet(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body(new ZodValidationPipe(ConnectWalletSchema)) body: ConnectWalletDto,
    @Req() req?: any,
  ) {
    this.assertOwnership(id, req);
    return this.authService.updateWallet(id, body.address);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Patch('users/:id/plan')
  async upgradePlan(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body(new ZodValidationPipe(UpdatePlanSchema)) body: UpdatePlanDto,
    @Req() req?: any,
  ) {
    this.assertOwnership(id, req);
    // UNVERIFIED: real billing in Phase 5
    return this.authService.upgradePlan(id, body.plan, body.txHash);
  }

  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post('users/:id/deposit')
  async deposit(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body(new ZodValidationPipe(DepositSchema)) body: DepositDto,
    @Headers('idempotency-key') idempotencyKeyHeader?: string,
    @Req() req?: any,
  ) {
    const actualReq = typeof idempotencyKeyHeader === 'object' && idempotencyKeyHeader !== null ? idempotencyKeyHeader : req;
    const actualKey = typeof idempotencyKeyHeader === 'string' ? idempotencyKeyHeader : (typeof req === 'string' ? req : undefined);
    this.assertOwnership(id, actualReq);
    if (!actualKey || !actualKey.trim()) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    const scopedKey = `user:${id}:idemp:${actualKey.trim()}`;
    return this.authService.deposit(id, body.amount, body.mode, body.txHash, scopedKey);
  }

  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post('users/:id/withdraw')
  async withdraw(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body(new ZodValidationPipe(WithdrawSchema)) body: WithdrawDto,
    @Headers('idempotency-key') idempotencyKeyHeader?: string,
    @Req() req?: any,
  ) {
    const actualReq = typeof idempotencyKeyHeader === 'object' && idempotencyKeyHeader !== null ? idempotencyKeyHeader : req;
    const actualKey = typeof idempotencyKeyHeader === 'string' ? idempotencyKeyHeader : (typeof req === 'string' ? req : undefined);
    this.assertOwnership(id, actualReq);
    if (!actualKey || !actualKey.trim()) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    const scopedKey = `user:${id}:idemp:${actualKey.trim()}`;
    return this.authService.createWithdrawal(id, {
      amount: body.amount,
      destinationAddress: body.destinationAddress,
      mode: body.mode,
      idempotencyKey: scopedKey,
      password: body.password,
    });
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('admin/users')
  async getAllUsers() {
    return this.authService.getAllUsers();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('admin/users/:id')
  async getUserDetails(@Param('id', ParseObjectIdPipe) id: string) {
    return this.authService.getUserDetails(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch('admin/users/:id')
  async updateUser(
    @Param('id', ParseObjectIdPipe) id: string,
    @Body(new ZodValidationPipe(AdminUpdateUserSchema)) body: AdminUpdateUserDto,
  ) {
    return this.authService.updateUser(id, body);
  }

  @Throttle({ default: { limit: 3, ttl: 3600000 } })
  @UseGuards(JwtAuthGuard)
  @Post('auth/wallet/rotate')
  async rotateWallet(@Req() req: any) {
    const callerId = req.user.id || req.user.sub;
    return this.authService.rotateWallet(callerId);
  }

  @UseGuards(JwtAuthGuard)
  @Get('auth/wallet/withdrawals')
  async getUserWithdrawals(@Req() req: any) {
    const callerId = req.user.id || req.user.sub;
    const withdrawals = await this.prisma.withdrawal.findMany({
      where: { userId: callerId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { withdrawals };
  }

  @UseGuards(JwtAuthGuard)
  @Get('auth/wallet/deposits')
  async getUserDeposits(@Req() req: any) {
    const callerId = req.user.id || req.user.sub;
    const deposits = await this.prisma.deposit.findMany({
      where: { userId: callerId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    return { deposits };
  }

  @Get('auth/wallet/treasury-gas')
  async getTreasuryGas() {
    return this.polygonChainService.getTreasuryGasBalance();
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Post('admin/withdrawals/:id/broadcast')
  async broadcastPayout(@Param('id', ParseObjectIdPipe) id: string) {
    return this.polygonChainService.broadcastPayout(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Post('admin/withdrawals/:id/resubmit')
  async resubmitWithdrawal(@Param('id', ParseObjectIdPipe) id: string) {
    return this.polygonChainService.resubmitWithdrawal(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('admin/reconciliation/withdrawals')
  async reconcileWithdrawals() {
    return this.polygonChainService.reconcileSettledWithdrawals();
  }
}
