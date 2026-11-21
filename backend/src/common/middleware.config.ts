import { json, urlencoded, raw } from 'express';

/**
 * Configures global body parsers ensuring /billing/webhook receives raw bytes exclusively,
 * preventing any re-serialization that breaks timing-safe HMAC-SHA512 verification.
 */
export function configureAppMiddleware(app: any) {
  // 1. Exclusive raw-body parser for /billing/webhook ONLY (registered before json parser)
  app.use(
    '/billing/webhook',
    raw({
      type: '*/*',
      verify: (req: any, _res: any, buf: Buffer) => {
        req.rawBody = buf;
      },
    }),
  );

  app.use('/billing/webhook', (req: any, _res: any, next: any) => {
    if (Buffer.isBuffer(req.body) && !req.rawBody) {
      req.rawBody = req.body;
    }
    next();
  });

  // 2. Explicit JSON parser for all routes except /billing/webhook
  app.use((req: any, res: any, next: any) => {
    const path = req.path || req.url || '';
    const originalUrl = req.originalUrl || '';
    if (
      path === '/billing/webhook' ||
      req.baseUrl === '/billing/webhook' ||
      originalUrl.startsWith('/billing/webhook')
    ) {
      return next();
    }
    json({
      limit: '1mb',
      verify: (r: any, _res: any, buf: Buffer) => {
        r.rawBody = buf;
      },
    })(req, res, next);
  });

  // 3. URL-encoded parser
  app.use(urlencoded({ extended: true, limit: '1mb' }));
}
