import { afterEach, describe, expect, it, vi } from 'vitest';
import { errorKey } from '../../src/lib/errors';

afterEach(() => vi.unstubAllGlobals());

describe('errorKey: friendly messages, never raw errors', () => {
  it('maps our database codes', () => {
    expect(errorKey({ code: 'DH001', message: 'bid_below_floor' })).toBe('errors.DH001');
  });

  it('says "no internet" only when the device is actually offline', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(errorKey(new TypeError('Failed to fetch'))).toBe('errors.network');
  });

  it('says the server is unreachable when online but the request fails', () => {
    vi.stubGlobal('navigator', { onLine: true });
    expect(errorKey(new TypeError('Failed to fetch'))).toBe('errors.server');
    expect(errorKey({ name: 'AuthRetryableFetchError', message: 'Failed to fetch' })).toBe('errors.server');
  });

  it('falls back to a generic message', () => {
    vi.stubGlobal('navigator', { onLine: true });
    expect(errorKey({ code: '42P01', message: 'relation "x" does not exist' })).toBe('errors.generic');
  });
});
