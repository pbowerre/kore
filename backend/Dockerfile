# Stage 1: Build NestJS application
FROM node:22-alpine AS builder

WORKDIR /app

RUN apk add --no-cache openssl libc6-compat

COPY package*.json ./
COPY prisma ./prisma/

RUN npm ci

COPY tsconfig*.json nest-cli.json ./
COPY src ./src/

RUN npx prisma generate
RUN npm run build
RUN cp -r src/auth/*.json dist/auth/ 2>/dev/null || true

# Stage 2: Production runner
FROM node:22-alpine AS runner

WORKDIR /app

RUN apk add --no-cache openssl libc6-compat

ENV NODE_ENV=production

COPY package*.json ./
COPY prisma ./prisma/

RUN npm ci --omit=dev && npm install --no-save prisma@5.22.0 && ./node_modules/.bin/prisma generate

COPY --from=builder /app/dist ./dist

EXPOSE 3500

CMD ["sh", "-c", "./node_modules/.bin/prisma db push --skip-generate --accept-data-loss && exec node dist/main"]
