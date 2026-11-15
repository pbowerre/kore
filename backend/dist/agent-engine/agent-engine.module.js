"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AgentEngineModule = void 0;
const common_1 = require("@nestjs/common");
const agent_engine_service_1 = require("./agent-engine.service");
const agent_engine_controller_1 = require("./agent-engine.controller");
const risk_module_1 = require("../risk/risk.module");
const agents_module_1 = require("../agents/agents.module");
const markets_module_1 = require("../markets/markets.module");
const ledger_module_1 = require("../ledger/ledger.module");
const quant_service_1 = require("../trading/quant.service");
const book_feed_service_1 = require("../trading/book-feed.service");
const auth_module_1 = require("../auth/auth.module");
const reasoning_context_service_1 = require("./reasoning-context.service");
const structured_output_service_1 = require("./structured-output.service");
const intent_gate_service_1 = require("./intent-gate.service");
const cost_control_service_1 = require("./cost-control.service");
const cycle_queue_service_1 = require("./cycle-queue.service");
let AgentEngineModule = class AgentEngineModule {
};
exports.AgentEngineModule = AgentEngineModule;
exports.AgentEngineModule = AgentEngineModule = __decorate([
    (0, common_1.Module)({
        imports: [risk_module_1.RiskModule, agents_module_1.AgentsModule, markets_module_1.MarketsModule, ledger_module_1.LedgerModule, auth_module_1.AuthModule],
        controllers: [agent_engine_controller_1.AgentEngineController],
        providers: [
            agent_engine_service_1.AgentEngineService,
            quant_service_1.QuantService,
            book_feed_service_1.BookFeedService,
            reasoning_context_service_1.ReasoningContextService,
            structured_output_service_1.StructuredOutputService,
            intent_gate_service_1.IntentGateService,
            cost_control_service_1.CostControlService,
            cycle_queue_service_1.CycleQueueService,
        ],
        exports: [
            agent_engine_service_1.AgentEngineService,
            quant_service_1.QuantService,
            book_feed_service_1.BookFeedService,
            reasoning_context_service_1.ReasoningContextService,
            structured_output_service_1.StructuredOutputService,
            intent_gate_service_1.IntentGateService,
            cost_control_service_1.CostControlService,
            cycle_queue_service_1.CycleQueueService,
        ],
    })
], AgentEngineModule);
//# sourceMappingURL=agent-engine.module.js.map