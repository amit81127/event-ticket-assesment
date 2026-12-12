import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  apiClient,
  ApiError,
  apiGet,
  apiPost,
  getApiBaseUrl,
  getErrorMessage,
  normalizeAxiosError,
  setAccessToken,
} from '../src/api/client';

describe('API Client', () => {
  afterEach(() => {
    setAccessToken(null);
    document.cookie = 'csrf=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/';
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('uses default base URL when VITE_API_BASE_URL is unset', () => {
    vi.stubEnv('VITE_API_BASE_URL', '');
    expect(getApiBaseUrl()).toBe('http://localhost:3000/api');
    expect(apiClient.defaults.withCredentials).toBe(true);
  });

  it('normalizes backend { error: { code, message } } payloads and network errors into ApiError', () => {
    const axiosErr = new AxiosError(
      'Request failed with status code 409',
      'ERR_BAD_REQUEST',
      undefined,
      undefined,
      {
        status: 409,
        statusText: 'Conflict',
        headers: {},
        config: { headers: new AxiosHeaders() } as InternalAxiosRequestConfig,
        data: {
          error: {
            code: 'INSUFFICIENT_SEATS',
            message: 'Not enough seats available',
          },
        },
      },
    );

    const parsed = normalizeAxiosError(axiosErr);
    expect(parsed).toBeInstanceOf(ApiError);
    expect(parsed.status).toBe(409);
    expect(parsed.code).toBe('INSUFFICIENT_SEATS');
    expect(parsed.message).toBe('Not enough seats available');
    expect(getErrorMessage(parsed)).toBe('Not enough seats available');

    const networkErr = new AxiosError('Network Error', 'ERR_NETWORK');
    const parsedNetwork = normalizeAxiosError(networkErr);
    expect(parsedNetwork.status).toBe(0);
    expect(parsedNetwork.code).toBe('NETWORK_ERROR');
  });

  it('attaches Bearer token, X-CSRF-Token on mutations, and Idempotency-Key', async () => {
    setAccessToken('jwt-token-123');
    document.cookie = 'csrf=csrf-token-xyz; path=/';

    const adapterSpy = vi.fn().mockImplementation((config: InternalAxiosRequestConfig) =>
      Promise.resolve({
        data: { ok: true },
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
      }),
    );

    const originalAdapter = apiClient.defaults.adapter;
    apiClient.defaults.adapter = adapterSpy;

    try {
      await apiGet<{ ok: boolean }>('/events');
      const getConfig = adapterSpy.mock.calls[0]?.[0] as InternalAxiosRequestConfig;
      expect(getConfig.headers.get('Authorization')).toBe('Bearer jwt-token-123');
      expect(getConfig.headers.get('X-CSRF-Token')).toBeUndefined();

      await apiPost<{ ok: boolean }>(
        '/events/1/book',
        { tickets: 2 },
        { idempotencyKey: '11111111-1111-4111-8111-111111111111' },
      );
      const postConfig = adapterSpy.mock.calls[1]?.[0] as InternalAxiosRequestConfig;
      expect(postConfig.headers.get('Authorization')).toBe('Bearer jwt-token-123');
      expect(postConfig.headers.get('X-CSRF-Token')).toBe('csrf-token-xyz');
      expect(postConfig.headers.get('Idempotency-Key')).toBe(
        '11111111-1111-4111-8111-111111111111',
      );
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }
  });
});
