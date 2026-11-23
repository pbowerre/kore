import {
  Injectable,
  CanActivate,
  ExecutionContext,
  NotFoundException,
  UnauthorizedException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { isValidObjectId } from '../../common/pipes/parse-object-id.pipe';

@Injectable()
export class OwnershipGuard implements CanActivate {
  constructor(private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const user = request.user;

    if (!user || !user.sub) {
      throw new UnauthorizedException('Authentication token required.');
    }

    if (user.role === 'ADMIN') {
      return true;
    }

    const { id } = request.params;
    if (!id) {
      return true;
    }

    // Invariant: Malformed ID must not reach Prisma inside the guard (returns 400 Bad Request)
    if (!isValidObjectId(id)) {
      throw new BadRequestException(
        `Invalid ObjectId format: "${id}". Expected a 24-character hexadecimal string.`,
      );
    }

    const path = request.path || request.url || '';

    // Route targeting /users/:id/*
    if (path.includes('/users/')) {
      if (id !== user.sub) {
        // Return 404 on ownership mismatch, never 403
        throw new NotFoundException(`User resource ${id} not found.`);
      }
      return true;
    }

    // Route targeting /agents/:id/*
    if (path.includes('/agents/')) {
      const agent = await this.prisma.agent.findUnique({
        where: { id },
        select: { ownerId: true, isPlatform: true, isSystemAgent: true },
      });

      if (!agent) {
        // Return 404 on ownership mismatch or not found, never 403
        throw new NotFoundException(`Agent resource ${id} not found.`);
      }

      // Passes when the agent is platform-owned
      if (agent.isPlatform || agent.isSystemAgent || !agent.ownerId) {
        return true;
      }

      // If owned by another user, return 404
      if (agent.ownerId !== user.sub) {
        throw new NotFoundException(`Agent resource ${id} not found.`);
      }

      return true;
    }

    return true;
  }
}
