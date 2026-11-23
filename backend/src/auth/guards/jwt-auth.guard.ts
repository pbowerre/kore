import {
  Injectable,
  CanActivate,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common';
import { verifyAccessToken, JwtPayload } from '../jwt.util';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const authHeader = request.headers['authorization'];

    if (!authHeader || typeof authHeader !== 'string') {
      throw new UnauthorizedException('Authentication token required.');
    }

    const [scheme, token] = authHeader.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Malformed authorization header. Expected Bearer <token>.');
    }

    try {
      const payload: JwtPayload = verifyAccessToken(token);
      request.user = { ...payload, id: payload.sub };
      return true;
    } catch (err: any) {
      throw new UnauthorizedException(err.message || 'Invalid or expired token.');
    }
  }
}
