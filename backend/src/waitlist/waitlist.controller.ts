import { Body, Controller, Get, Post, Query, HttpCode, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { WaitlistService } from './waitlist.service';

// Simple admin token guard (no auth module needed for V1)
const ADMIN_TOKEN = process.env.ADMIN_SECRET || 'koreai-admin-secret-2026';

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

  /** GET /waitlist/admin — protected by ?secret=ADMIN_TOKEN */
  @Get('admin')
  async admin(@Query('secret') secret: string) {
    if (secret !== ADMIN_TOKEN) throw new UnauthorizedException('Invalid admin token.');
    return this.waitlistService.getAll();
  }
}
