import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";
import { useLocalStorage } from "./lib/storage";
import type { HomeData } from "./types";

interface AppState {
  home: HomeData | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  theme: "light" | "dark";
  toggleTheme: () => void;
}

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [home, setHome] = useState<HomeData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [theme, setTheme] = useLocalStorage<"light" | "dark">("lb.theme", "light");

  const refresh = useCallback(async () => {
    try {
      setHome(await api.home());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Watch banks/ for question banks a code agent writes while the app is open.
  useEffect(() => {
    let last: string | null = null;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const { revision } = await api.revision();
        if (last != null && revision !== last) await refresh();
        last = revision;
      } catch {
        /* server restarting: try again on the next tick */
      }
    };
    void tick();
    const timer = window.setInterval(tick, 4000);
    const onFocus = () => void tick();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  return (
    <AppContext.Provider
      value={{ home, loading, error, refresh, theme, toggleTheme: () => setTheme(theme === "dark" ? "light" : "dark") }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp(): AppState {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp 必须在 AppProvider 内使用");
  return ctx;
}
