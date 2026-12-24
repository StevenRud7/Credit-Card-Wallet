/**
 * Who's signed in. In dev_local mode the API has one built-in user and nothing to sign in
 * to. In accounts mode the bearer token is read from the keychain at launch; without one
 * the app shows the sign-in screen.
 */
import { unwrap } from "@rp/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { api, setBearerToken, setUnauthorizedHandler } from "@/lib/api";
import { clearSessionToken, readSessionToken, saveSessionToken } from "@/lib/session-token";

export type SessionState = "loading" | "unreachable" | "signed-out" | "signed-in";

interface Session {
  state: SessionState;
  authMode: "dev_local" | "accounts" | undefined;
  signIn: (token: string) => Promise<void>;
  signOut: () => Promise<void>;
  retry: () => void;
}

const SessionContext = createContext<Session | null>(null);

/**
 * How long the launch check waits for the API. Without a limit iOS waits about a minute on
 * an address it can't route to, and the app sits on a blank screen meanwhile.
 */
export const HEALTH_TIMEOUT_MS = 8_000;

function withTimeout(signal: AbortSignal, ms: number): AbortSignal {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, ms);
  const stop = () => {
    clearTimeout(timer);
    controller.abort();
  };
  if (signal.aborted) stop();
  else signal.addEventListener("abort", stop);
  return controller.signal;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) =>
      unwrap(api.GET("/api/v1/health", { signal: withTimeout(signal, HEALTH_TIMEOUT_MS) })),
    retry: 0,
    staleTime: 5 * 60_000,
  });

  useEffect(() => {
    void readSessionToken()
      .catch(() => null)
      .then((stored) => {
        setBearerToken(stored);
        setToken(stored);
      });
  }, []);

  const signOut = useCallback(async () => {
    setBearerToken(null);
    setToken(null);
    await clearSessionToken();
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      void signOut();
    });
    return () => {
      setUnauthorizedHandler(null);
    };
  }, [signOut]);

  const signIn = useCallback(
    async (next: string) => {
      await saveSessionToken(next);
      setBearerToken(next);
      setToken(next);
      await queryClient.invalidateQueries();
    },
    [queryClient],
  );

  const authMode = health.data?.auth_mode;
  const state: SessionState =
    token === undefined || health.isPending
      ? "loading"
      : health.isError
        ? "unreachable"
        : authMode === "accounts" && !token
          ? "signed-out"
          : "signed-in";

  const value = useMemo<Session>(
    () => ({
      state,
      authMode,
      signIn,
      signOut,
      retry: () => {
        void health.refetch();
      },
    }),
    [state, authMode, signIn, signOut, health],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside SessionProvider");
  return session;
}
