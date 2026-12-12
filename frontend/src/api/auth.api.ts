import { apiGet, apiPost } from './client';
import type { AuthResponse, AuthUser } from './types';

export interface CredentialsInput {
  email: string;
  password: string;
}

export function registerUser(input: CredentialsInput): Promise<AuthResponse> {
  return apiPost<AuthResponse>('/auth/register', input);
}

export function loginUser(input: CredentialsInput): Promise<AuthResponse> {
  return apiPost<AuthResponse>('/auth/login', input);
}

export function logoutUser(): Promise<{ message: string }> {
  return apiPost<{ message: string }>('/auth/logout');
}

export async function fetchCurrentUser(): Promise<AuthUser> {
  const data = await apiGet<{ user: AuthUser }>('/auth/me');
  return data.user;
}
