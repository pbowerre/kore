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
exports.PrismaService = void 0;
const common_1 = require("@nestjs/common");
const client_1 = require("@prisma/client");
let PrismaService = class PrismaService extends client_1.PrismaClient {
    enableQueryCounting(force = false) {
        if (!this.countingEnabled && (force || process.env.PRISMA_QUERY_COUNT === 'true')) {
            this.countingEnabled = true;
            this.$use(async (params, next) => {
                this.queryCount++;
                return next(params);
            });
        }
    }
    isQueryCountingEnabled() {
        return this.countingEnabled;
    }
    constructor(databaseUrl) {
        super(databaseUrl ? { datasources: { db: { url: databaseUrl } } } : undefined);
        this.queryCount = 0;
        this.countingEnabled = false;
        if (process.env.PRISMA_QUERY_COUNT === 'true') {
            this.enableQueryCounting();
        }
    }
    async onModuleInit() {
        await this.$connect();
    }
};
exports.PrismaService = PrismaService;
exports.PrismaService = PrismaService = __decorate([
    (0, common_1.Injectable)(),
    __param(0, (0, common_1.Optional)()),
    __param(0, (0, common_1.Inject)('DATABASE_URL')),
    __metadata("design:paramtypes", [String])
], PrismaService);
//# sourceMappingURL=prisma.service.js.map