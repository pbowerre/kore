import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const realClientIp = req.headers?.['x-real-client-ip'];
    const ip = (typeof realClientIp === 'string' && realClientIp.trim()) || req.ip || req.socket?.remoteAddress || '127.0.0.1';
    const url = req.originalUrl || req.url || '';

    // Key /auth/login specifically on IP AND email
    if (url.includes('/auth/login') && req.body && req.body.email) {
      const cleanEmail = String(req.body.email).toLowerCase().trim();
      return `${ip}:${cleanEmail}`;
    }

    // Key /auth/refresh per IP (Item 1: layered ceiling at 60/min)
    if (url.includes('/auth/refresh')) {
      return `${ip}`;
    }

    // 1.7: Key authenticated requests per user (user.sub, user.id, or params.id)
    const userId = req.user?.sub || req.user?.id || req.params?.id;
    if (userId) {
      return `user:${userId}`;
    }

    return ip;
  }
}
