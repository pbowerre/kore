import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const ip = req.ips?.length ? req.ips[0] : (req.ip || req.headers?.['x-forwarded-for'] || req.socket?.remoteAddress || '127.0.0.1');
    const url = req.originalUrl || req.url || '';

    // Key /auth/login specifically on IP AND email
    if (url.includes('/auth/login') && req.body && req.body.email) {
      const cleanEmail = String(req.body.email).toLowerCase().trim();
      return `${ip}:${cleanEmail}`;
    }

    // Key authenticated requests per user
    if (req.user && req.user.sub) {
      return `user:${req.user.sub}`;
    }

    return ip;
  }
}
