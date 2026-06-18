import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

export type Theme = "light" | "dark";

interface ThemeCtx {
  theme: Theme;
  /** true when the user has explicitly chosen (vs following the OS). */
  explicit: boolean;
  setTheme: (t: Theme) => void;
  toggle: () => void;
  followSystem: () => void;
}

const Ctx = createContext<ThemeCtx | null>(null);
const STORAGE_KEY = "theme";

function osTheme(): Theme {
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function apply(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#162324" : "#F9F6EE");
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [explicit, setExplicit] = useState(() => !!localStorage.getItem(STORAGE_KEY));
  const [theme, setThemeState] = useState<Theme>(
    () => (localStorage.getItem(STORAGE_KEY) as Theme) || osTheme(),
  );

  useEffect(() => apply(theme), [theme]);

  // While following the OS, react to OS changes live.
  useEffect(() => {
    if (explicit) return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setThemeState(osTheme());
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [explicit]);

  const setTheme = (t: Theme) => {
    localStorage.setItem(STORAGE_KEY, t);
    setExplicit(true);
    setThemeState(t);
  };

  const value: ThemeCtx = {
    theme,
    explicit,
    setTheme,
    toggle: () => setTheme(theme === "dark" ? "light" : "dark"),
    followSystem: () => {
      localStorage.removeItem(STORAGE_KEY);
      setExplicit(false);
      setThemeState(osTheme());
    },
  };

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
