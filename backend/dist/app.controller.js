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
exports.AppController = void 0;
const common_1 = require("@nestjs/common");
const app_service_1 = require("./app.service");
const prisma_service_1 = require("./prisma/prisma.service");
const redis_service_1 = require("./redis/redis.service");
const cycle_queue_service_1 = require("./agent-engine/cycle-queue.service");
const circuit_breaker_1 = require("./common/circuit-breaker");
let AppController = class AppController {
    appService;
    prisma;
    redisService;
    cycleQueueService;
    constructor(appService, prisma, redisService, cycleQueueService) {
        this.appService = appService;
        this.prisma = prisma;
        this.redisService = redisService;
        this.cycleQueueService = cycleQueueService;
    }
    getHello() {
        return this.appService.getHello();
    }
    async getHealthz() {
        const breakers = circuit_breaker_1.defaultHostCircuitBreaker.getAllHostStates();
        let dbStatus = 'down';
        try {
            await this.prisma.$runCommandRaw({ ping: 1 });
            dbStatus = 'up';
        }
        catch {
            dbStatus = 'down';
        }
        let redisStatus = 'down';
        try {
            const pong = await this.redisService.ping(80);
            if (pong === 'PONG') {
                redisStatus = 'up';
            }
        }
        catch {
            redisStatus = 'down';
        }
        const queueDepth = this.cycleQueueService
            ? await this.cycleQueueService.getQueueDepth()
            : 0;
        if (dbStatus === 'down' || redisStatus === 'down') {
            throw new common_1.HttpException({
                status: 'error',
                db: dbStatus,
                redis: redisStatus,
                queueDepth,
                breakers,
            }, common_1.HttpStatus.SERVICE_UNAVAILABLE);
        }
        return {
            status: 'ok',
            db: dbStatus,
            redis: redisStatus,
            queueDepth,
            breakers,
        };
    }
};
exports.AppController = AppController;
__decorate([
    (0, common_1.Get)(),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", String)
], AppController.prototype, "getHello", null);
__decorate([
    (0, common_1.Get)('healthz'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AppController.prototype, "getHealthz", null);
exports.AppController = AppController = __decorate([
    (0, common_1.Controller)(),
    __param(3, (0, common_1.Optional)()),
    __metadata("design:paramtypes", [app_service_1.AppService,
        prisma_service_1.PrismaService,
        redis_service_1.RedisService,
        cycle_queue_service_1.CycleQueueService])
], AppController);
//# sourceMappingURL=app.controller.js.map