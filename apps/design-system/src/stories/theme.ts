// Flip data-theme on <html> so the in-app toggle works inside a story.
// The Storybook toolbar sets the same attribute; whichever acted last wins.
export function toggleTheme() {
  const el = document.documentElement;
  el.dataset.theme = el.dataset.theme === "dark" ? "light" : "dark";
}
