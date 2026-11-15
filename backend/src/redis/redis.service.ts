import {
  Injectable,
  Logger,
  OnModuleInit,
  OnApplicationShutdown,
  Optional,
  Inject,
} from '@nestjs/common';
import Redis from 'ioredis';

export const REDIS_CLIENT_TOKEN = 'REDIS_CLIENT_TOKEN';

@Injectable()
export class RedisService implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis;
  private isConnected = false;

  constructor(
    @Optional()
    @Inject(REDIS_CLIENT_TOKEN)
    customClient?: Redis,
  ) {
    if (customClient) {
      this.client = customClient;
      this.isConnected = true;
    } else {
      const url = process.env.REDIS_URL || 'redis://localhost:6379';
      this.client = new Redis(url, {
        lazyConnect: true,
        connectTimeout: 500,
        commandTimeout: 100,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
        retryStrategy: () => null, // Do not reconnect indefinitely on failure; fail fast
      });

      this.client.on('connect', () => {
        this.isConnected = true;
      });

      this.client.on('error', (err) => {
        this.isConnected = false;
      });
    }
  }

  async onModuleInit(): Promise<void> {
    const url = process.env.REDIS_URL || 'redis://localhost:6379';
    try {
      if (this.client.status === 'wait') {
        await Promise.race([
          this.client.connect(),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Redis connect timeout (fail-fast)')), 500),
          ),
        ]);
      }
      const pong = await this.ping(100);
      if (pong === 'PONG') {
        this.isConnected = true;
        this.logger.log(`Connected to Redis at ${url}`);
      }
    } catch (err: any) {
      this.isConnected = false;
      this.logger.warn(`Redis is unreachable at ${url}: ${err.message}`);
    }
  }

  async onApplicationShutdown(): Promise<void> {
    try {
      if (this.client && typeof this.client.quit === 'function') {
        await this.client.quit();
        this.logger.log('Redis client closed gracefully.');
      }
    } catch (err: any) {
      this.logger.warn(`Error closing Redis client: ${err.message}`);
    }
  }

  getClient(): Redis {
    return this.client;
  }

  async ping(timeoutMs = 80): Promise<string> {
    if (!this.isConnected && this.client.status !== 'ready' && this.client.status !== 'connecting') {
      throw new Error('Redis is not connected');
    }
    return await Promise.race([
      this.client.ping(),
      new Promise<string>((_, reject) =>
        setTimeout(() => reject(new Error('Redis ping timeout')), timeoutMs),
      ),
    ]);
  }

  async isHealthy(): Promise<boolean> {
    try {
      const res = await this.ping(80);
      return res === 'PONG';
    } catch {
      return false;
    }
  }

  async get(key: string): Promise<string | null> {
    return await this.client.get(key);
  }

  async set(key: string, value: string, mode?: 'EX', ttl?: number): Promise<'OK' | null> {
    if (mode === 'EX' && ttl !== undefined) {
      return await this.client.set(key, value, 'EX', ttl);
    }
    return await this.client.set(key, value);
  }

  async del(key: string): Promise<number> {
    return await this.client.del(key);
  }

  async eval(
    script: string,
    numKeys: number,
    ...args: (string | number)[]
  ): Promise<any> {
    return await (this.client as any).eval(script, numKeys, ...args);
  }
}

