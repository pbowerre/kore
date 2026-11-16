"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentEngineController = void 0;
const common_1 = require("@nestjs/common");
const throttler_1 = require("@nestjs/throttler");
const agent_engine_service_1 = require("./agent-engine.service");
const redis_service_1 = require("../redis/redis.service");
const jwt_auth_guard_1 = require("../auth/guards/jwt-auth.guard");
const ownership_guard_1 = require("../auth/guards/ownership.guard");
const roles_guard_1 = require("../auth/guards/roles.guard");
const roles_decorator_1 = require("../auth/decorators/roles.decorator");
const parse_object_id_pipe_1 = require("../common/pipes/parse-object-id.pipe");
const zod_validation_pipe_1 = require("../common/pipes/zod-validation.pipe");
const agent_engine_dto_1 = require("./dto/agent-engine.dto");
let AgentEngineController = class AgentEngineController {
    constructor(agentEngineService, redisService) {
        this.agentEngineService = agentEngineService;
        this.redisService = redisService;
    }
    async simulate(id, req, res, body, queryUserId) {
        if (body?.userId && body.userId !== req.user.sub) {
            throw new common_1.BadRequestException('userId in request body does not match authenticated user.');
        }
        if (queryUserId && queryUserId !== req.user.sub) {
            throw new common_1.BadRequestException('userId in query parameters does not match authenticated user.');
        }
        const idempotencyKey = req.headers?.['idempotency-key'] || body?.idempotencyKey;
        if (idempotencyKey && this.redisService) {
            const client = this.redisService.getClient();
            const lockKey = `idempotency:cycle:${idempotencyKey}`;
            const acquired = await client.set(lockKey, '1', 'EX', 120, 'NX');
            if (!acquired) {
                return { success: true, message: 'Agent simulation cycle already processed (idempotent).' };
            }
        }
        if (this.agentEngineService.costControlService && this.redisService) {
            const primaryModel = process.env.LLM_PRIMARY || 'groq/qwen/qwen3.8-27b';
            const client = this.redisService.getClient();
            const tokenKey = `tokens:${primaryModel}`;
            const spent = await client.get(tokenKey);
            if (spent && Number(spent) >= 8000) {
                const ttl = await client.ttl(tokenKey);
                const retryAfter = ttl > 0 ? ttl : 60;
                res.setHeader('Retry-After', String(retryAfter));
                throw new common_1.HttpException({
                    statusCode: 429,
                    message: `RATE_LIMIT_EXCEEDED: Token bucket exhausted for model [${primaryModel}]. 8,000/min ceiling reached.`,
                    retryAfter,
                }, common_1.HttpStatus.TOO_MANY_REQUESTS);
            }
        }
        await this.agentEngineService.runAgentCycle(id, req.user.sub);
        return { success: true, message: 'Agent simulation cycle completed successfully.' };
    }
    async deploy(id, req, body) {
        if (body.userId && body.userId !== req.user.sub) {
            throw new common_1.BadRequestException('userId in request body does not match authenticated user.');
        }
        return this.agentEngineService.deployAgent(id, {
            ...body,
            userId: req.user.sub,
        });
    }
    async runAllCycles() {
        await this.agentEngineService.runAllActiveCycles();
        return { success: true, message: 'Multi-agent scan and execution cycle completed.' };
    }
    async getSystemSummary() {
        return this.agentEngineService.getPlatformSummary();
    }
    async getPositions(req, queryUserId) {
        if (queryUserId && queryUserId !== req.user.sub) {
            throw new common_1.NotFoundException(`User portfolio not found.`);
        }
        return this.agentEngineService.getPositions(req.user.sub);
    }
    async getTrades(req, queryUserId) {
        if (queryUserId && queryUserId !== req.user.sub) {
            throw new common_1.NotFoundException(`User portfolio not found.`);
        }
        return this.agentEngineService.getTrades(req.user.sub);
    }
};
exports.AgentEngineController = AgentEngineController;
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, ownership_guard_1.OwnershipGuard),
    (0, common_1.Post)('agents/:id/simulate'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Res)({ passthrough: true })),
    __param(3, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(agent_engine_dto_1.SimulateAgentSchema))),
    __param(4, (0, common_1.Query)('userId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object, Object, String]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "simulate", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, ownership_guard_1.OwnershipGuard),
    (0, common_1.Post)('agents/:id/deploy'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Req)()),
    __param(2, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(agent_engine_dto_1.DeployAgentSchema))),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "deploy", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('ADMIN'),
    (0, throttler_1.Throttle)({ default: { limit: 2, ttl: 60000 } }),
    (0, common_1.Post)('agents/run-cycle'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "runAllCycles", null);
__decorate([
    (0, common_1.Get)('system/summary'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "getSystemSummary", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Get)('portfolio/positions'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)('userId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "getPositions", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Get)('portfolio/trades'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Query)('userId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, String]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "getTrades", null);
exports.AgentEngineController = AgentEngineController = __decorate([
    (0, common_1.Controller)(),
    __param(1, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [agent_engine_service_1.AgentEngineService,
        redis_service_1.RedisService])
], AgentEngineController);
//# sourceMappingURL=agent-engine.controller.js.map