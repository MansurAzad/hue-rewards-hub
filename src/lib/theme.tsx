import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getSiteSettings } from "@/lib/shop.functions";

export type Theme = "light" | "dark";

const STORAGE_KEY = "cartiva-theme";

/** Runs before first paint (injected in __root) so there is no theme flash. */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${STORAGE_KEY}");if(t!=="light"&&t!=="dark")t="light";document.documentElement.classList.toggle("dark",t==="dark");document.documentElement.dataset["theme"]=t;}catch(e){document.documentElement.dataset["theme"]="light";}})();`;

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
  document.documentElement.dataset["theme"] = theme;
}

const ThemeContext = createContext<{ theme: Theme; toggleTheme: () => void }>({
  theme: "light",
  toggleTheme: () => {},
});

export function useTheme() {
  return useContext(ThemeContext);
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("light");
  const [hasOwnChoice, setHasOwnChoice] = useState(false);
  const fetchSettings = useServerFn(getSiteSettings);

  // Admin-chosen default theme (Settings tab); only for visitors who have
  // not picked their own theme yet.
  const { data: settings } = useQuery({
    queryKey: ["site-settings"],
    queryFn: () => fetchSettings(),
    staleTime: 60_000,
    retry: 1,
  });

  useEffect(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(STORAGE_KEY);
    } catch {
      /* storage unavailable */
    }
    if (saved === "light" || saved === "dark") {
      setHasOwnChoice(true);
      setTheme(saved);
      applyTheme(saved);
    } else if (document.documentElement.dataset["theme"] === "light") {
      setTheme("light");
    }
  }, []);

  useEffect(() => {
    if (hasOwnChoice || !settings) return;
    const def = settings["default_theme"] === "dark" ? "dark" : "light";
    setTheme(def);
    applyTheme(def);
  }, [settings, hasOwnChoice]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      applyTheme(next);
      try {
        localStorage.setItem(STORAGE_KEY, next);
      } catch {
        /* storage unavailable */
      }
      return next;
    });
    setHasOwnChoice(true);
  }, []);

  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
}
