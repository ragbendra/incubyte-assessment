import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createApiClient, type ApiClient } from './api';
import { useAuth } from './auth';
import { API_BASE_URL } from './config';

const ApiContext = createContext<ApiClient | null>(null);

/** One API client for the app. It attaches the current token and ends the session on a 401. */
export function ApiProvider({ children }: { children: ReactNode }) {
  const { getToken, expire } = useAuth();
  const client = useMemo(
    () => createApiClient({ baseUrl: API_BASE_URL, getToken, onUnauthorized: expire }),
    [getToken, expire],
  );
  return <ApiContext.Provider value={client}>{children}</ApiContext.Provider>;
}

export function useApi(): ApiClient {
  const client = useContext(ApiContext);
  if (!client) throw new Error('useApi must be used inside ApiProvider');
  return client;
}
