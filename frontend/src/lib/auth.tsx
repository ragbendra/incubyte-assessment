import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { clearAuth, loadAuth, saveAuth, type Auth } from './auth-storage';
import { useClock } from './clock';

interface AuthState {
  auth: Auth | null;
  /** True after the user pressed Log out, so the guard does not remember where they were. */
  signedOutByUser: boolean;
  /** True after the server rejected the token, so the login screen can say why. */
  sessionExpired: boolean;
}

interface AuthContextValue extends AuthState {
  signIn: (auth: Auth) => void;
  /** The user chose to leave. */
  signOut: () => void;
  /** The server rejected the token. The guard sends the user to /login and remembers the page. */
  expire: () => void;
  /** Always the latest token, even before React has re-rendered. */
  getToken: () => string | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const clock = useClock();
  const [state, setState] = useState<AuthState>(() => ({
    auth: loadAuth(clock.now()),
    signedOutByUser: false,
    sessionExpired: false,
  }));
  const tokenRef = useRef<string | null>(state.auth?.token ?? null);

  const signIn = useCallback((auth: Auth) => {
    saveAuth(auth);
    tokenRef.current = auth.token;
    setState({ auth, signedOutByUser: false, sessionExpired: false });
  }, []);

  const end = useCallback((signedOutByUser: boolean) => {
    clearAuth();
    tokenRef.current = null;
    setState({ auth: null, signedOutByUser, sessionExpired: !signedOutByUser });
  }, []);

  const signOut = useCallback(() => end(true), [end]);
  const expire = useCallback(() => end(false), [end]);
  const getToken = useCallback(() => tokenRef.current, []);

  const value = useMemo<AuthContextValue>(
    () => ({ ...state, signIn, signOut, expire, getToken }),
    [state, signIn, signOut, expire, getToken],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
