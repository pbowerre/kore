export declare class CreateAgentDto {
    name: string;
    slug: string;
    description: string;
    marketCategories: string[];
    minProbabilityEdge: number;
    minConfidence: number;
    liquidityPreference: string;
    maxPositionSize: number;
    maxDailyLoss: number;
    maxDrawdown: number;
    maxOpenPositions: number;
}
