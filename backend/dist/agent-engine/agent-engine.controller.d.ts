import { AgentEngineService } from './agent-engine.service';
export declare class AgentEngineController {
    private readonly agentEngineService;
    constructor(agentEngineService: AgentEngineService);
    simulate(id: string): Promise<{
        message: string;
    }>;
}
