import { Page, BrowserContext, request as playwrightRequest } from '@playwright/test';
import { USER_A_CREDENTIALS, USER_B_CREDENTIALS } from './seed.js';

let testIpIndex = 10;

export async function loginViaApi(
  context: BrowserContext,
  baseURL: string,
  email: string,
  password?: string,
): Promise<{ accessToken: string; user: any; cookieHeader: string }> {
  const reqContext = await playwrightRequest.newContext({ baseURL });
  const clientIp = `127.0.0.${testIpIndex++}`;
  const res = await reqContext.post('/auth/login', {
    data: { email, password },
    headers: {
      'x-forwarded-for': clientIp,
    },
  });

  if (!res.ok()) {
    throw new Error(`Login failed for ${email}: ${res.status()} ${await res.text()}`);
  }

  const data = await res.json();
  const setCookie = res.headers()['set-cookie'] || '';

  // Forward cookie into the browser context if present
  if (setCookie) {
    const parts = setCookie.split(';');
    const [nameVal] = parts[0].split('=');
    const val = parts[0].substring(nameVal.length + 1);
    await context.addCookies([
      {
        name: nameVal.trim(),
        value: val.trim(),
        url: `${baseURL}/auth`,
        httpOnly: true,
        sameSite: 'Strict',
      },
    ]);
  }

  return { accessToken: data.accessToken, user: data.user, cookieHeader: setCookie };
}

export function invalidateUserACache() {
  // no-op retained for backwards-compatibility
}

export async function loginUserA(context: BrowserContext, baseURL: string) {
  return loginViaApi(context, baseURL, USER_A_CREDENTIALS.email, USER_A_CREDENTIALS.password);
}

export async function loginUserB(context: BrowserContext, baseURL: string) {
  return loginViaApi(context, baseURL, USER_B_CREDENTIALS.email, USER_B_CREDENTIALS.password);
}
