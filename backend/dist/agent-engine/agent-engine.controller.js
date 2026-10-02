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
    async simulate(id) {
        await this.agentEngineService.runAgentCycle(id);
        return { message: 'Agent simulation cycle completed successfully.' };
    }
};
exports.AgentEngineController = AgentEngineController;
__decorate([
    (0, common_1.Post)(':id/simulate'),
    __param(0, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AgentEngineController.prototype, "simulate", null);
exports.AgentEngineController = AgentEngineController = __decorate([
    (0, common_1.Controller)('agents'),
    __metadata("design:paramtypes", [agent_engine_service_1.AgentEngineService])
], AgentEngineController);
//# sourceMappingURL=agent-engine.controller.js.map