import { PrismaService } from '../prisma/prisma.service';
import { RiskService } from '../risk/risk.service';
import { AgentsService } from '../agents/agents.service';
export declare class AgentEngineService {
    private prisma;
    private riskService;
    private agentsService;
    private readonly logger;
    constructor(prisma: PrismaService, riskService: RiskService, agentsService: AgentsService);
    private mockAIReasoning;
    runAgentCycle(agentId: string): Promise<void>;
}
