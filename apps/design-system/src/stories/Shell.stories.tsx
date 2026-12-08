import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { Sidebar } from "../components/Sidebar";
import { sections } from "../mock/data";
import { toggleTheme } from "./theme";

const meta: Meta = { title: "Shell/Sidebar", parameters: { layout: "fullscreen" } };
export default meta;

export const Default: StoryObj = {
  render: () => {
    const [current, setCurrent] = useState("home");
    return (
      <div className="flex h-screen">
        <Sidebar sections={sections} current={current} onNavigate={setCurrent} onToggleTheme={toggleTheme} />
        <main className="flex-1 p-8 text-(--muted)">תוכן</main>
      </div>
    );
  },
};
