import { BrowserContext, request as playwrightRequest } from '@playwright/test';
import { USER_A_CREDENTIALS, USER_B_CREDENTIALS } from './seed.js';

type CachedSession = { accessToken: string; user: any; cookieHeader: string };
let cachedUserA: CachedSession | null = null;

async function injectRefreshCookie(context: BrowserContext, baseURL: string, setCookie: string) {
  if (!setCookie) return;
  const match = setCookie.match(/refreshToken=([^;]+)/);
  if (!match) return;
  await context.addCookies([
    {
      name: 'refreshToken',
      value: match[1].trim(),
      url: `${baseURL}/auth`,
      httpOnly: true,
      sameSite: 'Strict',
    },
  ]);
}

function attachRefreshSync(context: BrowserContext, baseURL: string) {
  context.on('response', async (resp) => {
    if (!resp.url().includes('/auth/refresh') || !resp.ok()) return;
    try {
      const sc = await resp.headerValue('set-cookie');
      if (sc && sc.includes('refreshToken=') && cachedUserA) {
        cachedUserA.cookieHeader = sc;
      } else {
        const cookies = await context.cookies(`${baseURL}/auth`);
        const rt = cookies.find((c) => c.name === 'refreshToken');
        if (rt && cachedUserA) {
          cachedUserA.cookieHeader = `refreshToken=${rt.value}`;
        }
      }
      const body = await resp.json().catch(() => null);
      if (body?.accessToken && cachedUserA) {
        cachedUserA.accessToken = body.accessToken;
      }
    } catch {
      // Context may close concurrently at test teardown
    }
  });
}

export async function loginViaApi(
  context: BrowserContext,
  baseURL: string,
  email: string,
  password?: string,
): Promise<CachedSession> {
  const reqContext = await playwrightRequest.newContext({ baseURL });
  const res = await reqContext.post('/auth/login', {
    data: { email, password },
  });

  if (!res.ok()) {
    throw new Error(`Login failed for ${email}: ${res.status()} ${await res.text()}`);
  }

  const data = await res.json();
  const setCookie = res.headers()['set-cookie'] || '';

  await injectRefreshCookie(context, baseURL, setCookie);
  await reqContext.dispose();

  return { accessToken: data.accessToken, user: data.user, cookieHeader: setCookie };
}

export function invalidateUserACache() {
  cachedUserA = null;
}

export async function loginUserA(context: BrowserContext, baseURL: string) {
  if (cachedUserA) {
    await injectRefreshCookie(context, baseURL, cachedUserA.cookieHeader);
    attachRefreshSync(context, baseURL);
    return { ...cachedUserA };
  }
  const session = await loginViaApi(context, baseURL, USER_A_CREDENTIALS.email, USER_A_CREDENTIALS.password);
  cachedUserA = { ...session };
  attachRefreshSync(context, baseURL);
  return session;
}

export async function loginUserB(context: BrowserContext, baseURL: string) {
  return loginViaApi(context, baseURL, USER_B_CREDENTIALS.email, USER_B_CREDENTIALS.password);
}
