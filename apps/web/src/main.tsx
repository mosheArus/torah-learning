import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./globals.css";
import App from "./App";
import { initTheme } from "./theme";
import { initProgress } from "./lib/progressStore";

initTheme();
// Progress/visited/marks hydrate before first render, exactly like the vanilla
// boot — every view reads them synchronously from memory.
initProgress()
  .catch(() => {})
  .finally(() => {
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <App />
      </StrictMode>
    );
  });
