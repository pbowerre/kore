import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAgentDto } from './dto/create-agent.dto';
import { toMinor } from '../common/money';

@Injectable()
export class AgentsService {
  constructor(private prisma: PrismaService) {}

  async create(createAgentDto: any, userId?: string) {
    const {
      name,
      slug,
      description,
      role = 'TRADING',
      specialty = 'ARBITRAGE',
      marketCategories = ['Crypto'],
      minProbabilityEdge = 15,
      minConfidence = 70,
      liquidityPreference = 'High',
      maxPositionSize = 100,
      maxDailyLoss = 200,
      maxDrawdown = 15,
      maxOpenPositions = 5,
    } = createAgentDto;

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
            maxPositionSizeMinor: toMinor(Number(maxPositionSize) || 100),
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
