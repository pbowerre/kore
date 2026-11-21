"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppModule = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const throttler_1 = require("@nestjs/throttler");
const schedule_1 = require("@nestjs/schedule");
const app_controller_1 = require("./app.controller");
const app_service_1 = require("./app.service");
const prisma_module_1 = require("./prisma/prisma.module");
const agents_module_1 = require("./agents/agents.module");
const markets_module_1 = require("./markets/markets.module");
const risk_module_1 = require("./risk/risk.module");
const agent_engine_module_1 = require("./agent-engine/agent-engine.module");
const waitlist_module_1 = require("./waitlist/waitlist.module");
const auth_module_1 = require("./auth/auth.module");
const ledger_module_1 = require("./ledger/ledger.module");
const billing_module_1 = require("./billing/billing.module");
const scheduler_module_1 = require("./scheduler/scheduler.module");
const redis_module_1 = require("./redis/redis.module");
const wallet_module_1 = require("./wallet/wallet.module");
const custom_throttler_guard_1 = require("./auth/guards/custom-throttler.guard");
let AppModule = class AppModule {
};
exports.AppModule = AppModule;
exports.AppModule = AppModule = __decorate([
    (0, common_1.Module)({
        imports: [
            throttler_1.ThrottlerModule.forRoot([
                {
                    name: 'default',
                    ttl: 60000,
                    limit: 60,
                },
            ]),
            schedule_1.ScheduleModule.forRoot(),
            prisma_module_1.PrismaModule,
            agents_module_1.AgentsModule,
            markets_module_1.MarketsModule,
            risk_module_1.RiskModule,
            agent_engine_module_1.AgentEngineModule,
            waitlist_module_1.WaitlistModule,
            auth_module_1.AuthModule,
            ledger_module_1.LedgerModule,
            billing_module_1.BillingModule,
            scheduler_module_1.SchedulerModule,
            redis_module_1.RedisModule,
            wallet_module_1.WalletModule,
        ],
        controllers: [app_controller_1.AppController],
        providers: [
            app_service_1.AppService,
            {
                provide: core_1.APP_GUARD,
                useClass: custom_throttler_guard_1.CustomThrottlerGuard,
            },
        ],
    })
], AppModule);
//# sourceMappingURL=app.module.js.map