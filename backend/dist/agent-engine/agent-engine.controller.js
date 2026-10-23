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
const agent_engine_service_1 = require("./agent-engine.service");
let AgentEngineController = class AgentEngineController {
    constructor(agentEngineService) {
        this.agentEngineService = agentEngineService;
    }
    async simulate(id, userId) {
        await this.agentEngineService.runAgentCycle(id, userId);
        return { success: true, message: 'Agent simulation cycle completed successfully.' };
    }
    async deploy(id, body) {
        return this.agentEngineService.deployAgent(id, body);
    }
    async runAllCycles() {
        await this.agentEngineService.runAllActiveCycles();
        return { success: true, message: 'Multi-agent scan and execution cycle completed.' };
    }
    async getSystemSummary() {
        return this.agentEngineService.getPlatformSummary();
    }
    async getPositions(userId) {
        return this.agentEngineService.getPositions(userId);
    }
    async getTrades(userId) {
        return this.agentEngineService.getTrades(userId);
    }
};
exports.AgentEngineController = AgentEngineController;
__decorate([
    (0, common_1.Post)('agents/:id/simulate'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Query)('userId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, String]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "simulate", null);
__decorate([
    (0, common_1.Post)('agents/:id/deploy'),
    __param(0, (0, common_1.Param)('id')),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "deploy", null);
__decorate([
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
    (0, common_1.Get)('portfolio/positions'),
    __param(0, (0, common_1.Query)('userId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "getPositions", null);
__decorate([
    (0, common_1.Get)('portfolio/trades'),
    __param(0, (0, common_1.Query)('userId')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "getTrades", null);
exports.AgentEngineController = AgentEngineController = __decorate([
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [agent_engine_service_1.AgentEngineService])
], AgentEngineController);
//# sourceMappingURL=agent-engine.controller.js.map