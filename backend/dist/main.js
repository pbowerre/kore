"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const core_1 = require("@nestjs/core");
const common_1 = require("@nestjs/common");
const helmet_1 = require("helmet");
const cookieParser = require("cookie-parser");
const middleware_config_1 = require("./common/middleware.config");
const app_module_1 = require("./app.module");
const env_schema_1 = require("./config/env.schema");
BigInt.prototype.toJSON = function () {
    return this.toString();
};
async function bootstrap() {
    const env = (0, env_schema_1.validateEnv)();
    const app = await core_1.NestFactory.create(app_module_1.AppModule, {
        rawBody: true,
        bodyParser: false,
    });
    app.set('trust proxy', 1);
    app.use((0, helmet_1.default)());
    app.use(cookieParser());
    (0, middleware_config_1.configureAppMiddleware)(app);
    const allowedOrigins = env.CORS_ORIGIN
        ? env.CORS_ORIGIN.split(',').map((o) => o.trim())
        : ['http://localhost:5173', 'http://localhost:5174', 'http://localhost:3000', 'http://127.0.0.1:5173'];
    app.enableCors({
        origin: (origin, callback) => {
            if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
                callback(null, true);
            }
            else {
                callback(new Error('Not allowed by CORS'));
            }
        },
        credentials: true,
    });
    app.useGlobalPipes(new common_1.ValidationPipe({
        transform: true,
        whitelist: true,
    }));
    app.enableShutdownHooks();
    await app.listen(env.PORT || 3000);
}
bootstrap();
//# sourceMappingURL=main.js.map