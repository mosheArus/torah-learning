// Theme handling, carried over from the vanilla client: the preference lives in
// localStorage "torah-theme" (same key, so the user's choice survives the
// migration). Unlike the old client — which left the attribute unstamped for
// "system" and relied on media queries — we always resolve to an explicit
// data-theme, and follow live system changes while no preference is saved.

const KEY = "torah-theme";

export type Theme = "light" | "dark";

const media = () => window.matchMedia("(prefers-color-scheme: dark)");

function saved(): Theme | null {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : null;
  } catch {
    return null;
  }
}

export function currentTheme(): Theme {
  return saved() ?? (media().matches ? "dark" : "light");
}

function stamp(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
}

export function initTheme(onChange?: (t: Theme) => void) {
  stamp(currentTheme());
  media().addEventListener("change", () => {
    if (!saved()) {
      stamp(currentTheme());
      onChange?.(currentTheme());
    }
  });
}

export function toggleTheme(): Theme {
  const next: Theme = currentTheme() === "dark" ? "light" : "dark";
  try {
    localStorage.setItem(KEY, next);
  } catch {}
  stamp(next);
  return next;
}
