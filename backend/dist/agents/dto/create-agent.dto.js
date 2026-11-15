"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.CreateAgentSchema = void 0;
const zod_1 = require("zod");
exports.CreateAgentSchema = zod_1.z.object({
    name: zod_1.z.string().min(1, 'Name is required'),
    slug: zod_1.z.string().optional(),
    description: zod_1.z.string().optional(),
    role: zod_1.z.enum(['TRADING', 'ANALYSIS', 'ARBITRAGE', 'SENTINEL']).optional(),
    specialty: zod_1.z.enum(['PREDICTION', 'ARBITRAGE', 'MOMENTUM', 'VALUE', 'RISK']).optional(),
    marketCategories: zod_1.z.union([zod_1.z.string(), zod_1.z.array(zod_1.z.string())]).optional(),
    minProbabilityEdge: zod_1.z.number().min(0).max(100).optional(),
    minConfidence: zod_1.z.number().min(0).max(100).optional(),
    liquidityPreference: zod_1.z.string().optional(),
    maxPositionSize: zod_1.z.number().positive().optional(),
    maxDailyLoss: zod_1.z.number().positive().optional(),
    maxDrawdown: zod_1.z.number().min(0).max(100).optional(),
    maxOpenPositions: zod_1.z.number().int().positive().optional(),
    ownerId: zod_1.z.string().optional(),
    userId: zod_1.z.string().optional(),
});
//# sourceMappingURL=create-agent.dto.js.map