// The app shell every screen story renders inside: the dark sidebar, the search
// header and the scrolling content column. Lives outside the story files so
// Screens and Settings frame their content identically.

import { useState, type ReactNode } from "react";
import { SearchField, Input } from "@heroui/react";
import { Sidebar } from "../components/Sidebar";
import { sections } from "../mock/data";
import { toggleTheme } from "./theme";

export function Frame({ current, children }: { current: string; children: ReactNode }) {
  const [active, setActive] = useState(current);
  return (
    <div className="flex h-screen">
      <Sidebar sections={sections} current={active} onNavigate={setActive} onToggleTheme={toggleTheme} />
      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-4 border-b border-(--separator) px-6 py-3">
          <SearchField aria-label="חיפוש" className="w-full max-w-md">
            <Input placeholder="חיפוש בשיעורים ובתמלולים…" />
          </SearchField>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="p-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
