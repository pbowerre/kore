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
  UnauthorizedException,
  ForbiddenException,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AuthService } from './auth.service';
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

@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post(['auth/signup', 'auth/register'])
  @HttpCode(HttpStatus.CREATED)
  async signup(
    @Body() body: { name: string; email: string; password?: string; plan?: string },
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
    @Body() body: { email: string; password?: string },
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

  @Post('auth/refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() body?: { refreshToken?: string },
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
    @Body() body?: { refreshToken?: string },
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

  @UseGuards(JwtAuthGuard)
  @Get('auth/me')
  async me(@Req() req: any) {
    return this.authService.me(req.user.sub);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Patch('users/:id/mode')
  async updateMode(
    @Param('id') id: string,
    @Body() body: { mode: 'TEST' | 'LIVE' },
  ) {
    return this.authService.updateMode(id, body.mode);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Patch('users/:id/plan')
  async upgradePlan(
    @Param('id') id: string,
    @Body() body: { plan: string; txHash?: string },
  ) {
    // UNVERIFIED: real billing in Phase 5
    return this.authService.upgradePlan(id, body.plan, body.txHash);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post('users/:id/deposit')
  async deposit(
    @Param('id') id: string,
    @Body() body: { amount: number; mode: 'TEST' | 'LIVE'; txHash?: string },
  ) {
    // FAKE: real chain verification in Phase 6
    return this.authService.deposit(id, body.amount, body.mode, body.txHash);
  }

  @UseGuards(JwtAuthGuard, OwnershipGuard)
  @Post('users/:id/withdraw')
  async withdraw(
    @Param('id') id: string,
    @Body() body: { amount: number; mode?: 'TEST' | 'LIVE' },
  ) {
    return this.authService.withdraw(id, body.amount, body.mode);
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
  async getUserDetails(@Param('id') id: string) {
    return this.authService.getUserDetails(id);
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Patch('admin/users/:id')
  async updateUser(
    @Param('id') id: string,
    @Body() body: { plan?: string; mode?: 'TEST' | 'LIVE'; testBalance?: number; liveBalance?: number; testBalanceMinor?: number; liveBalanceMinor?: number; reason?: string },
  ) {
    return this.authService.updateUser(id, body);
  }
}
