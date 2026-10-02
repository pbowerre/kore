import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateAgentDto } from './dto/create-agent.dto';

@Injectable()
export class AgentsService {
  constructor(private prisma: PrismaService) {}

  async create(createAgentDto: CreateAgentDto, userId: string) {
    const {
      name,
      slug,
      description,
      marketCategories,
      minProbabilityEdge,
      minConfidence,
      liquidityPreference,
      maxPositionSize,
      maxDailyLoss,
      maxDrawdown,
      maxOpenPositions
    } = createAgentDto;

    return this.prisma.agent.create({
      data: {
        name,
        slug,
        description: description || '',
        ownerId: userId,
        status: 'DRAFT',
        strategy: {
          create: {
            marketCategories,
            minProbabilityEdge,
            minConfidence,
            liquidityPreference,
          }
        },
        riskConfig: {
          create: {
            maxPositionSize,
            maxDailyLoss,
            maxDrawdown,
            maxOpenPositions,
          }
        }
      },
      include: {
        strategy: true,
        riskConfig: true,
      }
    });
  }

  async findAll() {
    return this.prisma.agent.findMany({
      include: {
        strategy: true,
        riskConfig: true,
      },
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
        agent: { select: { name: true, slug: true } },
      }
    });
  }

  async getGlobalReasoningFeed() {
    return this.prisma.reasoningEvent.findMany({
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        agent: { select: { name: true, slug: true } },
      }
    });
  }
}
