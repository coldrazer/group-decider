import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { cookieSecure } from './identity';

const request = (url: string) => new NextRequest(url);

afterEach(() => vi.unstubAllEnvs());

describe('cookieSecure', () => {
  it('is always Secure in production and in tests, wherever the request came from', () => {
    for (const env of ['production', 'test']) {
      vi.stubEnv('NODE_ENV', env);
      for (const url of [
        'http://192.168.1.20:3000/',
        'http://localhost:3000/',
        'https://decide.test/',
      ]) {
        expect(cookieSecure(request(url))).toBe(true);
      }
    }
  });

  it('only drops Secure for the dev server on a plain-http LAN address', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(cookieSecure(request('http://192.168.1.20:3000/'))).toBe(false);
    expect(cookieSecure(request('http://10.0.0.7:3000/'))).toBe(false);
    expect(cookieSecure(request('http://localhost:3000/'))).toBe(true); // browsers allow it there
    expect(cookieSecure(request('http://127.0.0.1:3000/'))).toBe(true);
    expect(cookieSecure(request('https://abc.trycloudflare.com/'))).toBe(true);
  });
});
