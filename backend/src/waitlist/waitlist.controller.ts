import { Body, Controller, Get, Post, HttpCode, HttpStatus, UseGuards } from '@nestjs/common';
import { WaitlistService } from './waitlist.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';

@Controller('waitlist')
export class WaitlistController {
  constructor(private readonly waitlistService: WaitlistService) {}

  /** POST /waitlist — public, join the waitlist */
  @Post()
  @HttpCode(HttpStatus.CREATED)
  async join(
    @Body() body: { name: string; email: string; referredBy?: string },
  ) {
    return this.waitlistService.join(body.name, body.email, body.referredBy);
  }

  /** GET /waitlist/count — public, returns { count: number } */
  @Get('count')
  async count() {
    return this.waitlistService.getCount();
  }

  /** GET /waitlist/admin — protected by JwtAuthGuard and RolesGuard */
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('ADMIN')
  @Get('admin')
  async admin() {
    return this.waitlistService.getAll();
  }
}
