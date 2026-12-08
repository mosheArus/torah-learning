import type { Preview, Decorator } from "@storybook/react-vite";
import { withThemeByDataAttribute } from "@storybook/addon-themes";
import { useEffect } from "react";
import "../src/tokens/tokens.css";
import "./preview.css";

const withFonts: Decorator = (Story, ctx) => {
  const fonts = (ctx.globals.fonts as string) || "heebo";
  useEffect(() => {
    document.documentElement.dataset.fonts = fonts;
  }, [fonts]);
  return <Story />;
};

// Palette (sepia = current app, ink = proposed) is orthogonal to light/dark:
// tokens.css keys the semantic vars on data-palette × data-theme.
const withPalette: Decorator = (Story, ctx) => {
  const palette = (ctx.globals.palette as string) || "ink";
  useEffect(() => {
    document.documentElement.dataset.palette = palette;
  }, [palette]);
  return <Story />;
};

const preview: Preview = {
  globalTypes: {
    palette: {
      description: "Color palette",
      toolbar: {
        title: "Palette",
        icon: "paintbrush",
        dynamicTitle: true,
        items: [
          { value: "ink", title: "Ink — paper + tekhelet + gold (proposed)" },
          { value: "sepia", title: "Sepia — warm ink + amber (current)" },
        ],
      },
    },
    fonts: {
      description: "Display typeface for headings",
      toolbar: {
        title: "Fonts",
        icon: "paragraph",
        dynamicTitle: true,
        items: [
          { value: "heebo", title: "Heebo only (current)" },
          { value: "frank", title: "Frank Ruhl Libre + Heebo" },
          { value: "david", title: "David Libre + Heebo" },
          { value: "noto", title: "Noto Serif Hebrew + Heebo" },
          { value: "rubik", title: "Rubik + Heebo" },
        ],
      },
    },
  },
  initialGlobals: { palette: "ink", fonts: "frank" },
  decorators: [
    withFonts,
    withPalette,
    withThemeByDataAttribute({
      themes: { light: "light", dark: "dark" },
      defaultTheme: "light",
      attributeName: "data-theme",
    }),
  ],
  parameters: {
    layout: "padded",
    backgrounds: { disable: true },
    options: { storySort: { order: ["Design", "Primitives", "Shell", "Screens"] } },
  },
};

export default preview;
