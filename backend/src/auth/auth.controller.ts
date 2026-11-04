import { Controller, Post, Get, Patch, Body, Query, Param, HttpCode, HttpStatus } from '@nestjs/common';
import { AuthService } from './auth.service';

@Controller()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('auth/signup')
  @HttpCode(HttpStatus.CREATED)
  async signup(
    @Body() body: { name: string; email: string; password?: string; plan?: string },
  ) {
    return this.authService.signup(body.name, body.email, body.password, body.plan);
  }

  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: { email: string; password?: string },
  ) {
    return this.authService.login(body.email, body.password);
  }

  @Patch('users/:id/mode')
  async updateMode(
    @Param('id') id: string,
    @Body() body: { mode: 'TEST' | 'LIVE' },
  ) {
    return this.authService.updateMode(id, body.mode);
  }

  @Patch('users/:id/plan')
  async upgradePlan(
    @Param('id') id: string,
    @Body() body: { plan: string; txHash?: string },
  ) {
    return this.authService.upgradePlan(id, body.plan, body.txHash);
  }

  @Post('users/:id/deposit')
  async deposit(
    @Param('id') id: string,
    @Body() body: { amount: number; mode: 'TEST' | 'LIVE'; txHash?: string },
  ) {
    return this.authService.deposit(id, body.amount, body.mode, body.txHash);
  }

  @Post('users/:id/withdraw')
  async withdraw(
    @Param('id') id: string,
    @Body() body: { amount: number; mode?: 'TEST' | 'LIVE' },
  ) {
    return this.authService.withdraw(id, body.amount, body.mode);
  }

  @Get('admin/users')
  async getAllUsers(@Query('secret') secret: string) {
    return this.authService.getAllUsers(secret);
  }

  @Get('admin/users/:id')
  async getUserDetails(@Param('id') id: string, @Query('secret') secret: string) {
    return this.authService.getUserDetails(id, secret);
  }

  @Patch('admin/users/:id')
  async updateUser(
    @Param('id') id: string,
    @Query('secret') secret: string,
    @Body() body: { plan?: string; mode?: 'TEST' | 'LIVE'; testBalance?: number; liveBalance?: number; testBalanceMinor?: number; liveBalanceMinor?: number; reason?: string },
  ) {
    return this.authService.updateUser(id, body, secret);
  }
}
