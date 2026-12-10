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
exports.AuthController = void 0;
const common_1 = require("@nestjs/common");
const auth_service_1 = require("./auth.service");
const polygon_chain_service_1 = require("../chain/polygon-chain.service");
const prisma_service_1 = require("../prisma/prisma.service");
const jwt_auth_guard_1 = require("./guards/jwt-auth.guard");
const roles_guard_1 = require("./guards/roles.guard");
const ownership_guard_1 = require("./guards/ownership.guard");
const roles_decorator_1 = require("./decorators/roles.decorator");
const token_service_1 = require("./token.service");
const throttler_1 = require("@nestjs/throttler");
const parse_object_id_pipe_1 = require("../common/pipes/parse-object-id.pipe");
const zod_validation_pipe_1 = require("../common/pipes/zod-validation.pipe");
const auth_dto_1 = require("./dto/auth.dto");
let AuthController = class AuthController {
    authService;
    polygonChainService;
    prisma;
    constructor(authService, polygonChainService, prisma) {
        this.authService = authService;
        this.polygonChainService = polygonChainService;
        this.prisma = prisma;
    }
    async signup(body, res) {
        const result = await this.authService.signup(body.name, body.email, body.password, body.plan);
        res.cookie(token_service_1.REFRESH_COOKIE_NAME, result.refreshToken, (0, token_service_1.getRefreshCookieOptions)());
        return {
            success: true,
            accessToken: result.accessToken,
            user: result.user,
        };
    }
    async login(body, res) {
        const result = await this.authService.login(body.email, body.password);
        res.cookie(token_service_1.REFRESH_COOKIE_NAME, result.refreshToken, (0, token_service_1.getRefreshCookieOptions)());
        return {
            success: true,
            accessToken: result.accessToken,
            user: result.user,
        };
    }
    async refresh(req, res, body) {
        if (process.env.COOKIE_CROSS_SITE === 'true') {
            const originHeader = req.headers.origin;
            const refererHeader = req.headers.referer;
            let requestOrigin = originHeader;
            if (!requestOrigin && refererHeader) {
                try {
                    requestOrigin = new URL(refererHeader).origin;
                }
                catch { }
            }
            const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000')
                .split(',')
                .map((s) => s.trim());
            const isAllowed = requestOrigin && (allowedOrigins.includes('*') || allowedOrigins.includes(requestOrigin));
            if (!isAllowed) {
                throw new common_1.ForbiddenException('Cross-site origin not allowed for token refresh');
            }
        }
        const token = req.cookies?.[token_service_1.REFRESH_COOKIE_NAME] || body?.refreshToken;
        if (!token) {
            throw new common_1.UnauthorizedException('Refresh token missing.');
        }
        const result = await this.authService.refresh(token);
        res.cookie(token_service_1.REFRESH_COOKIE_NAME, result.refreshToken, (0, token_service_1.getRefreshCookieOptions)());
        return {
            success: true,
            accessToken: result.accessToken,
            user: result.user,
        };
    }
    async logout(req, res, body) {
        if (process.env.COOKIE_CROSS_SITE === 'true') {
            const originHeader = req.headers.origin;
            const refererHeader = req.headers.referer;
            let requestOrigin = originHeader;
            if (!requestOrigin && refererHeader) {
                try {
                    requestOrigin = new URL(refererHeader).origin;
                }
                catch { }
            }
            const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:3000')
                .split(',')
                .map((s) => s.trim());
            const isAllowed = requestOrigin && (allowedOrigins.includes('*') || allowedOrigins.includes(requestOrigin));
            if (!isAllowed) {
                throw new common_1.ForbiddenException('Cross-site origin not allowed for logout');
            }
        }
        const token = req.cookies?.[token_service_1.REFRESH_COOKIE_NAME] || body?.refreshToken;
        await this.authService.logout(token);
        res.clearCookie(token_service_1.REFRESH_COOKIE_NAME, (0, token_service_1.getRefreshCookieClearOptions)());
        return { success: true, message: 'Logged out successfully.' };
    }
    assertOwnership(id, req) {
        if (!req || typeof req !== 'object' || !req.user) {
            return;
        }
        const callerId = req.user.id || req.user.sub;
        const isAdmin = req.user.role === 'ADMIN';
        if (!isAdmin && id !== callerId) {
            throw new common_1.ForbiddenException(`Forbidden: caller ${callerId} cannot access resources of user ${id}.`);
        }
    }
    async me(req) {
        return this.authService.me(req.user.sub);
    }
    async updateMode(id, body, req) {
        this.assertOwnership(id, req);
        return this.authService.updateMode(id, body.mode);
    }
    async patchAuthWallet(req, body) {
        const callerId = req.user.id || req.user.sub;
        return this.authService.updateWallet(callerId, body.address);
    }
    async updateWallet(id, body, req) {
        this.assertOwnership(id, req);
        return this.authService.updateWallet(id, body.address);
    }
    async connectWallet(id, body, req) {
        this.assertOwnership(id, req);
        return this.authService.updateWallet(id, body.address);
    }
    async upgradePlan(id, body, req) {
        this.assertOwnership(id, req);
        return this.authService.upgradePlan(id, body.plan, body.txHash);
    }
    async deposit(id, body, idempotencyKeyHeader, req) {
        const actualReq = typeof idempotencyKeyHeader === 'object' && idempotencyKeyHeader !== null ? idempotencyKeyHeader : req;
        const actualKey = typeof idempotencyKeyHeader === 'string' ? idempotencyKeyHeader : (typeof req === 'string' ? req : undefined);
        this.assertOwnership(id, actualReq);
        if (!actualKey || !actualKey.trim()) {
            throw new common_1.BadRequestException('Idempotency-Key header is required.');
        }
        const scopedKey = `user:${id}:idemp:${actualKey.trim()}`;
        return this.authService.deposit(id, body.amount, body.mode, body.txHash, scopedKey);
    }
    async withdraw(id, body, idempotencyKeyHeader, req) {
        const actualReq = typeof idempotencyKeyHeader === 'object' && idempotencyKeyHeader !== null ? idempotencyKeyHeader : req;
        const actualKey = typeof idempotencyKeyHeader === 'string' ? idempotencyKeyHeader : (typeof req === 'string' ? req : undefined);
        this.assertOwnership(id, actualReq);
        if (!actualKey || !actualKey.trim()) {
            throw new common_1.BadRequestException('Idempotency-Key header is required.');
        }
        const scopedKey = `user:${id}:idemp:${actualKey.trim()}`;
        return this.authService.createWithdrawal(id, {
            amount: body.amount,
            destinationAddress: body.destinationAddress,
            mode: body.mode,
            idempotencyKey: scopedKey,
            password: body.password,
        });
    }
    async getAllUsers() {
        return this.authService.getAllUsers();
    }
    async getUserDetails(id) {
        return this.authService.getUserDetails(id);
    }
    async updateUser(id, body) {
        return this.authService.updateUser(id, body);
    }
    async rotateWallet(req) {
        const callerId = req.user.id || req.user.sub;
        return this.authService.rotateWallet(callerId);
    }
    async getUserWithdrawals(req) {
        const callerId = req.user.id || req.user.sub;
        const withdrawals = await this.prisma.withdrawal.findMany({
            where: { userId: callerId },
            orderBy: { createdAt: 'desc' },
            take: 50,
        });
        return { withdrawals };
    }
    async getUserDeposits(req) {
        const callerId = req.user.id || req.user.sub;
        const deposits = await this.prisma.deposit.findMany({
            where: { userId: callerId },
            orderBy: { createdAt: 'desc' },
            take: 50,
        });
        return { deposits };
    }
    async getTreasuryGas() {
        return this.polygonChainService.getTreasuryGasBalance();
    }
    async broadcastPayout(id) {
        return this.polygonChainService.broadcastPayout(id);
    }
    async resubmitWithdrawal(id) {
        return this.polygonChainService.resubmitWithdrawal(id);
    }
    async reconcileWithdrawals() {
        return this.polygonChainService.reconcileSettledWithdrawals();
    }
};
exports.AuthController = AuthController;
__decorate([
    (0, throttler_1.Throttle)({ default: { limit: 3, ttl: 60000 } }),
    (0, common_1.Post)(['auth/signup', 'auth/register']),
    (0, common_1.HttpCode)(common_1.HttpStatus.CREATED),
    __param(0, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.SignupSchema))),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "signup", null);
__decorate([
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60000 } }),
    (0, common_1.Post)('auth/login'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.LoginSchema))),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "login", null);
__decorate([
    (0, throttler_1.Throttle)({ default: { limit: 60, ttl: 60000 } }),
    (0, common_1.Post)('auth/refresh'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __param(2, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.RefreshSchema))),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "refresh", null);
__decorate([
    (0, common_1.Post)('auth/logout'),
    (0, common_1.HttpCode)(common_1.HttpStatus.OK),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Res)({ passthrough: true })),
    __param(2, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.LogoutSchema))),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "logout", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Get)('auth/me'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "me", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, ownership_guard_1.OwnershipGuard),
    (0, common_1.Patch)('users/:id/mode'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.UpdateModeSchema))),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "updateMode", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Patch)('auth/wallet'),
    __param(0, (0, common_1.Req)()),
    __param(1, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.ConnectWalletSchema))),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "patchAuthWallet", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, ownership_guard_1.OwnershipGuard),
    (0, common_1.Patch)(['users/:id/wallet', 'users/:id/connect-wallet']),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.ConnectWalletSchema))),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "updateWallet", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, ownership_guard_1.OwnershipGuard),
    (0, common_1.Post)(['users/:id/wallet', 'users/:id/connect-wallet']),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.ConnectWalletSchema))),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "connectWallet", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, ownership_guard_1.OwnershipGuard),
    (0, common_1.Patch)('users/:id/plan'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.UpdatePlanSchema))),
    __param(2, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "upgradePlan", null);
__decorate([
    (0, throttler_1.Throttle)({ default: { limit: 10, ttl: 60000 } }),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, ownership_guard_1.OwnershipGuard),
    (0, common_1.Post)('users/:id/deposit'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.DepositSchema))),
    __param(2, (0, common_1.Headers)('idempotency-key')),
    __param(3, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, String, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "deposit", null);
__decorate([
    (0, throttler_1.Throttle)({ default: { limit: 5, ttl: 60000 } }),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, ownership_guard_1.OwnershipGuard),
    (0, common_1.Post)('users/:id/withdraw'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.WithdrawSchema))),
    __param(2, (0, common_1.Headers)('idempotency-key')),
    __param(3, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object, String, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "withdraw", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('ADMIN'),
    (0, common_1.Get)('admin/users'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getAllUsers", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('ADMIN'),
    (0, common_1.Get)('admin/users/:id'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getUserDetails", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('ADMIN'),
    (0, common_1.Patch)('admin/users/:id'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __param(1, (0, common_1.Body)(new zod_validation_pipe_1.ZodValidationPipe(auth_dto_1.AdminUpdateUserSchema))),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "updateUser", null);
__decorate([
    (0, throttler_1.Throttle)({ default: { limit: 3, ttl: 3600000 } }),
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Post)('auth/wallet/rotate'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "rotateWallet", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Get)('auth/wallet/withdrawals'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getUserWithdrawals", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard),
    (0, common_1.Get)('auth/wallet/deposits'),
    __param(0, (0, common_1.Req)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getUserDeposits", null);
__decorate([
    (0, common_1.Get)('auth/wallet/treasury-gas'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "getTreasuryGas", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('ADMIN'),
    (0, common_1.Post)('admin/withdrawals/:id/broadcast'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "broadcastPayout", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('ADMIN'),
    (0, common_1.Post)('admin/withdrawals/:id/resubmit'),
    __param(0, (0, common_1.Param)('id', parse_object_id_pipe_1.ParseObjectIdPipe)),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String]),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "resubmitWithdrawal", null);
__decorate([
    (0, common_1.UseGuards)(jwt_auth_guard_1.JwtAuthGuard, roles_guard_1.RolesGuard),
    (0, roles_decorator_1.Roles)('ADMIN'),
    (0, common_1.Get)('admin/reconciliation/withdrawals'),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], AuthController.prototype, "reconcileWithdrawals", null);
exports.AuthController = AuthController = __decorate([
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [auth_service_1.AuthService,
        polygon_chain_service_1.PolygonChainService,
        prisma_service_1.PrismaService])
], AuthController);
//# sourceMappingURL=auth.controller.js.map