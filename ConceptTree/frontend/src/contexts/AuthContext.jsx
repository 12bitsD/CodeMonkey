import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  AUTH_EXPIRED_EVENT,
  authApi,
  tokenManager,
} from "../services/api";

const AuthContext = createContext();

const decodeBase64Url = (value) => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const paddingLength = (4 - (normalized.length % 4)) % 4;
  return atob(`${normalized}${"=".repeat(paddingLength)}`);
};

const parseTokenPayload = (token) => {
  const [, payloadPart] = token.split(".");
  if (!payloadPart) {
    throw new Error("Missing JWT payload");
  }

  const payload = JSON.parse(decodeBase64Url(payloadPart));
  if (!payload?.sub) {
    throw new Error("Missing JWT subject");
  }

  if (payload.exp && Date.now() >= payload.exp * 1000) {
    throw new Error("JWT expired");
  }

  return payload;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};

const applyAuthSession = (data) => {
  tokenManager.set(data.token);
  return { id: data.user?.id || data.id, ...data.user };
};

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const isAuthenticated = Boolean(user);

  const clearAuth = useCallback(() => {
    tokenManager.remove();
    setUser(null);
  }, []);

  useEffect(() => {
    const token = tokenManager.get();
    if (token) {
      try {
        const payload = parseTokenPayload(token);
        setUser({ id: payload.sub });
      } catch (error) {
        console.error("Failed to restore token", error);
        clearAuth();
      }
    }
    setIsLoading(false);
  }, [clearAuth]);

  useEffect(() => {
    window.addEventListener(AUTH_EXPIRED_EVENT, clearAuth);
    return () => {
      window.removeEventListener(AUTH_EXPIRED_EVENT, clearAuth);
    };
  }, [clearAuth]);

  const authenticate = useCallback(async (request, email, password) => {
    try {
      const data = await request(email, password);
      setUser(applyAuthSession(data));
      return { success: true, data };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }, []);

  const register = useCallback(
    (email, password) => authenticate(authApi.register, email, password),
    [authenticate],
  );

  const login = useCallback(
    (email, password) => authenticate(authApi.login, email, password),
    [authenticate],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      clearAuth();
    }
  }, [clearAuth]);

  const value = useMemo(
    () => ({
      isAuthenticated,
      user,
      isLoading,
      register,
      login,
      logout,
    }),
    [isAuthenticated, user, isLoading, register, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
