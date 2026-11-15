import {
  Injectable,
  NotFoundException,
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAgentDto } from './dto/create-agent.dto';
import { toMinor, fromMinor } from '../common/money';
import { TIERS, getTierLimits, PlanType } from '../config/tiers';

@Injectable()
export class AgentsService {
  private readonly logger = new Logger(AgentsService.name);

  constructor(private prisma: PrismaService) {}

  async create(createAgentDto: any, userId?: string) {
    const specialty = createAgentDto.specialty || 'ARBITRAGE';
    let tier = TIERS.FREE;
    let plan: PlanType = 'FREE';

    if (userId) {
      // Invariant: fresh DB read to avoid stale token plan caching
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { plan: true },
      });
      plan = (user?.plan || 'FREE') as PlanType;
      tier = getTierLimits(plan);

      // Allowed specialty restriction (e.g. Free tier allowedSpecialties = ['ARBITRAGE'])
      if (tier.allowedSpecialties && !tier.allowedSpecialties.includes(specialty)) {
        throw new HttpException(
          { statusCode: 402, message: 'CUSTOM_AGENT_LIMIT', error: 'Payment Required' },
          HttpStatus.PAYMENT_REQUIRED,
        );
      }

      // Advanced risk controls: return 402 with upgrade code below Plus
      const hasCustomRisk =
        createAgentDto.maxDrawdown !== undefined ||
        createAgentDto.maxDailyLoss !== undefined ||
        createAgentDto.maxOpenPositions !== undefined;
      if (hasCustomRisk && !tier.advancedRisk) {
        throw new HttpException(
          { statusCode: 402, message: 'ADVANCED_RISK_LIMIT', error: 'Payment Required' },
          HttpStatus.PAYMENT_REQUIRED,
        );
      }

      // Count existing custom agents for this user
      const existingCustomAgents = await this.prisma.agent.count({
        where: {
          ownerId: userId,
          isPlatform: false,
          isSystemAgent: false,
        },
      });

      // Uniform check for all tiers: 402 CUSTOM_AGENT_LIMIT when >= tier.customAgents
      if (existingCustomAgents >= tier.customAgents) {
        throw new HttpException(
          { statusCode: 402, message: 'CUSTOM_AGENT_LIMIT', error: 'Payment Required' },
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
    }

    const {
      name,
      slug,
      description,
      role = 'TRADING',
      marketCategories = ['Crypto'],
      minProbabilityEdge = 15,
      minConfidence = 70,
      liquidityPreference = 'High',
      maxPositionSize = fromMinor(tier.maxPositionMinor),
      maxDailyLoss = 200,
      maxDrawdown = 15,
      maxOpenPositions = 5,
    } = createAgentDto;

    const requestedMaxPosMinor = toMinor(
      Number(maxPositionSize) || fromMinor(tier.maxPositionMinor),
    );

    if (userId && requestedMaxPosMinor > tier.maxPositionMinor) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'POSITION_ABOVE_TIER',
        message: `Requested maxPositionSize exceeds ${plan} tier limit of $${fromMinor(tier.maxPositionMinor)}.`,
        maxAllowedMinor: tier.maxPositionMinor,
        maxAllowedUsd: fromMinor(tier.maxPositionMinor),
      });
    }

    const effectiveMaxPosMinor = requestedMaxPosMinor;

    const safeSlug = slug || (name ? name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') : `agent-${Date.now()}`);

    return this.prisma.agent.create({
      data: {
        name,
        slug: safeSlug,
        description: description || '',
        ownerId: userId || undefined,
        role,
        specialty,
        status: 'ACTIVE',
        isSystemAgent: false,
        winRate: 65.0,
        strategy: {
          create: {
            marketCategories: Array.isArray(marketCategories) ? marketCategories : [marketCategories],
            minProbabilityEdge: Number(minProbabilityEdge) || 12,
            minConfidence: Number(minConfidence) || 75,
            liquidityPreference: String(liquidityPreference) || 'High',
          },
        },
        riskConfig: {
          create: {
            maxPositionSizeMinor: effectiveMaxPosMinor,
            maxDailyLossMinor: toMinor(Number(maxDailyLoss) || 200),
            maxDrawdown: Number(maxDrawdown) || 15,
            maxOpenPositions: Number(maxOpenPositions) || 5,
          },
        },
      },
      include: {
        strategy: true,
        riskConfig: true,
      },
    });
  }

  async findAll(role?: string) {
    const where: any = {};
    if (role && role !== 'ALL') {
      where.role = role;
    }
    return this.prisma.agent.findMany({
      where,
      include: {
        strategy: true,
        riskConfig: true,
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async findOne(id: string) {
    const agent = await this.prisma.agent.findUnique({
      where: { id },
      include: {
        strategy: true,
        riskConfig: true,
      },
    });
    if (!agent) {
      throw new NotFoundException(`Agent with ID ${id} not found`);
    }
    return agent;
  }

  async updateStatus(id: string, status: any) {
    return this.prisma.agent.update({
      where: { id },
      data: { status },
    });
  }

  async getReasoningFeed(id: string) {
    return this.prisma.reasoningEvent.findMany({
      where: { agentId: id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        agent: { select: { name: true, slug: true, role: true, specialty: true } },
      },
    });
  }

  async getGlobalReasoningFeed() {
    return this.prisma.reasoningEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        agent: { select: { name: true, slug: true, role: true, specialty: true } },
      },
    });
  }
}
