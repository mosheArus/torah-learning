# design-system

An isolated Storybook for redesigning the torah-learning client. Nothing in
`apps/web` imports from here, and nothing here talks to the server: every
story renders on mock data from `src/mock`.

```
pnpm --filter design-system dev     # http://localhost:6006
```

Layout:

- `src/tokens/tokens.css` — the palette and semantic variables. Started as a
  copy of `apps/web/src/globals.css`; change freely, then port back.
- `src/components/` — the primitives (cards, rows, sidebar, buttons). Same
  starting point: copies of the app's components with store dependencies
  replaced by props.
- `src/mock/` — Hebrew mock data shaped like `apps/web/src/api.ts`.
- `src/stories/` — one file per concern: tokens, primitives, shell, screens.

Toolbar: the theme switch (light / dark) and the font-pair switch
(Heebo only, Frank Ruhl Libre, David Libre, Noto Serif Hebrew, Rubik) can be
combined. The display face is written to `--font-display` on `<html>`.
