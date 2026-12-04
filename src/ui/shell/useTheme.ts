import { useCallback, useEffect, useState } from "react";

export type Theme = "dark" | "light";

const read = (): Theme => {
  try {
    return localStorage.getItem("theme") === "light" ? "light" : "dark"; // dark is the default, like ShareX
  } catch {
    return "dark";
  }
};

export const useTheme = () => {
  const [theme, setTheme] = useState<Theme>(read);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* storage can be unavailable; the theme still applies for this session */
    }
  }, [theme]);

  const toggle = useCallback(() => setTheme((t) => (t === "dark" ? "light" : "dark")), []);
  return { theme, toggle };
};
