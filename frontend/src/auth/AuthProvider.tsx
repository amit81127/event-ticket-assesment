import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  fetchCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
  type CredentialsInput,
} from '../api/auth.api';
import { setAccessToken } from '../api/client';
import type { AuthUser } from '../api/types';
import { AuthContext, type AuthContextValue } from './authContext';

const TOKEN_STORAGE_KEY = 'event_ticket_auth_token';

function readStoredToken(): string | null {
  try {
    return typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(TOKEN_STORAGE_KEY) : null;
  } catch {
    return null;
  }
}

function writeStoredToken(token: string | null): void {
  try {
    if (typeof sessionStorage === 'undefined') {
      return;
    }
    if (token) {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browser modes.
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    const storedToken = readStoredToken();
    if (storedToken) {
      setAccessToken(storedToken);
    }

    fetchCurrentUser()
      .then((currentUser) => {
        if (active) {
          setUser(currentUser);
        }
      })
      .catch(() => {
        if (active) {
          setAccessToken(null);
          writeStoredToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (active) {
          setIsLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  const applySession = useCallback((token: string, nextUser: AuthUser) => {
    setAccessToken(token);
    writeStoredToken(token);
    setUser(nextUser);
  }, []);

  const login = useCallback(
    async (input: CredentialsInput): Promise<AuthUser> => {
      const result = await loginUser(input);
      applySession(result.token, result.user);
      return result.user;
    },
    [applySession],
  );

  const register = useCallback(
    async (input: CredentialsInput): Promise<AuthUser> => {
      const result = await registerUser(input);
      applySession(result.token, result.user);
      return result.user;
    },
    [applySession],
  );

  const logout = useCallback(async (): Promise<void> => {
    try {
      await logoutUser();
    } catch {
      // Clear local session state even if server token already expired.
    } finally {
      setAccessToken(null);
      writeStoredToken(null);
      setUser(null);
      queryClient.clear();
    }
  }, [queryClient]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      isAuthenticated: user !== null,
      login,
      register,
      logout,
    }),
    [user, isLoading, login, register, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
