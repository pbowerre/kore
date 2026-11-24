import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import * as cookieParser from 'cookie-parser';
import { configureAppMiddleware } from './common/middleware.config';
import { AppModule } from './app.module';
import { validateEnv } from './config/env.schema';

// Ensure BigInt values (e.g. 6dp dustUnits or amountUnits) serialize as strings in Express JSON responses
(BigInt.prototype as any).toJSON = function () {
  return this.toString();
};

async function bootstrap() {
  const env = validateEnv();

  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true,
    bodyParser: false,
  });

  // Close XFF spoof path: trust 1 hop from upstream reverse proxy (Nginx)
  app.set('trust proxy', 1);

  app.use(helmet());
  app.use(cookieParser());

  // Configure body parsers (exclusive raw body for /billing/webhook, JSON for all others)
  configureAppMiddleware(app);

  const allowedOrigins = env.CORS_ORIGIN
    ? env.CORS_ORIGIN.split(',').map((o) => o.trim())
    : ['http://localhost:5173', 'http://localhost:5174','http://localhost:3000', 'http://127.0.0.1:5173'];

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    credentials: true,
  });

  app.useGlobalPipes(new ValidationPipe({
    transform: true,
    whitelist: true,
  }));

  app.enableShutdownHooks();

  await app.listen(env.PORT || 3000);
}
bootstrap();