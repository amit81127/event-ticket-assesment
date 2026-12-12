import { createContext, useContext } from 'react';
import type { CredentialsInput } from '../api/auth.api';
import type { AuthUser } from '../api/types';

export interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isAuthenticated: boolean;
  login: (input: CredentialsInput) => Promise<AuthUser>;
  register: (input: CredentialsInput) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
