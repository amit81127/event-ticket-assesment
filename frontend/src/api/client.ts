import axios, {
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import type { ApiErrorPayload } from './types';

const MUTATING_METHODS = new Set(['post', 'put', 'patch', 'delete']);
const DEFAULT_DEV_API_BASE_URL = 'http://localhost:3000/api';
const DEFAULT_PROD_API_BASE_URL = 'https://event-ticket-assesment.onrender.com/api';

let accessToken: string | null = null;

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getApiBaseUrl(isProd = import.meta.env.PROD): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (configured && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  return isProd ? DEFAULT_PROD_API_BASE_URL : DEFAULT_DEV_API_BASE_URL;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    Object.setPrototypeOf(this, ApiError.prototype);
  }
}

export function getErrorMessage(error: unknown, fallback = 'Something went wrong'): string {
  if (error instanceof ApiError) {
    return error.message;
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined' || !document.cookie) {
    return undefined;
  }
  for (const part of document.cookie.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      const value = part.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(value);
      } catch {
        return value;
      }
    }
  }
  return undefined;
}

function isApiErrorPayload(data: unknown): data is ApiErrorPayload {
  if (typeof data !== 'object' || data === null || !('error' in data)) {
    return false;
  }
  const errObj = data.error;
  return (
    typeof errObj === 'object' &&
    errObj !== null &&
    typeof (errObj as { code?: unknown }).code === 'string' &&
    typeof (errObj as { message?: unknown }).message === 'string'
  );
}

export function normalizeAxiosError(error: unknown): ApiError {
  if (error instanceof ApiError) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const status = error.response?.status ?? 0;
    const data: unknown = error.response?.data;

    if (isApiErrorPayload(data)) {
      return new ApiError(status, data.error.code, data.error.message);
    }
    if (!error.response) {
      return new ApiError(0, 'NETWORK_ERROR', 'Network error. Please check your connection.');
    }
    return new ApiError(status, 'REQUEST_FAILED', error.message || 'Request failed');
  }
  if (error instanceof Error) {
    return new ApiError(0, 'UNKNOWN_ERROR', error.message);
  }
  return new ApiError(0, 'UNKNOWN_ERROR', 'An unexpected error occurred');
}

export function createApiClient(baseURL = getApiBaseUrl()): AxiosInstance {
  const client = axios.create({
    baseURL,
    withCredentials: true,
    headers: {
      'Content-Type': 'application/json',
    },
  });

  client.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    if (accessToken) {
      config.headers.set('Authorization', `Bearer ${accessToken}`);
    }

    const method = (config.method ?? 'get').toLowerCase();
    if (MUTATING_METHODS.has(method)) {
      const csrfToken = readCookie('csrf');
      if (csrfToken) {
        config.headers.set('X-CSRF-Token', csrfToken);
      }
    }

    return config;
  });

  client.interceptors.response.use(
    (response) => response,
    (error: unknown) => Promise.reject(normalizeAxiosError(error)),
  );

  return client;
}

export const apiClient = createApiClient();

export interface RequestOptions {
  params?: Record<string, string | number | boolean | undefined>;
  idempotencyKey?: string;
  signal?: AbortSignal;
}

function buildAxiosConfig(options?: RequestOptions): AxiosRequestConfig {
  const headers: Record<string, string> = {};
  if (options?.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  return {
    ...(options?.params ? { params: options.params } : {}),
    ...(options?.signal ? { signal: options.signal } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
  };
}

export async function apiGet<T>(url: string, options?: RequestOptions): Promise<T> {
  const response = await apiClient.get<T>(url, buildAxiosConfig(options));
  return response.data;
}

export async function apiPost<T>(
  url: string,
  body?: unknown,
  options?: RequestOptions,
): Promise<T> {
  const response = await apiClient.post<T>(url, body, buildAxiosConfig(options));
  return response.data;
}

export async function apiPut<T>(url: string, body?: unknown, options?: RequestOptions): Promise<T> {
  const response = await apiClient.put<T>(url, body, buildAxiosConfig(options));
  return response.data;
}

export async function apiDelete<T>(url: string, options?: RequestOptions): Promise<T> {
  const response = await apiClient.delete<T>(url, buildAxiosConfig(options));
  return response.data;
}
