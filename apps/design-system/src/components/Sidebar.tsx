// The dark sidebar, copied from apps/web/src/components/Sidebar.tsx with the
// router replaced by props (`current`, `onNavigate`) so it renders on mock data.
// Icons are Lucide line icons tinted by the sidebar tokens — never emoji, whose
// own colors fight the palette and render differently per OS.

import type { LucideIcon } from "lucide-react";
import {
  Home,
  CalendarDays,
  Target,
  Clapperboard,
  PenLine,
  Headphones,
  Video,
  BookOpen,
  ScrollText,
  FileText,
  FolderOpen,
  Settings,
  SunMoon,
} from "lucide-react";

export interface SidebarSection {
  title: string;
  icon: string;
}

const SECTION_ICONS: Record<string, LucideIcon> = {
  audio: Headphones,
  video: Video,
  book: BookOpen,
  scroll: ScrollText,
  article: FileText,
  collection: FolderOpen,
};

function NavItem({
  id,
  icon: Icon,
  label,
  current,
  onPress,
}: {
  id: string;
  icon: LucideIcon;
  label: string;
  current: string;
  onPress: () => void;
}) {
  const active = current === id;
  return (
    <button
      type="button"
      onClick={onPress}
      aria-current={active ? "page" : undefined}
      className={
        "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-[14px] transition-colors " +
        (active
          ? "bg-(--sidebar-active) font-semibold text-(--sidebar-fg)"
          : "text-(--sidebar-fg-dim) hover:bg-(--sidebar-active)/60 hover:text-(--sidebar-fg)")
      }
    >
      <Icon size={17} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
      <span className="truncate">{label}</span>
    </button>
  );
}

function GroupLabel({ children }: { children: string }) {
  return (
    <div className="px-3 pt-3 pb-1 text-[11.5px] font-medium uppercase tracking-wide text-(--sidebar-fg-dim)">
      {children}
    </div>
  );
}

export function Sidebar({
  sections,
  current,
  onNavigate,
  onToggleTheme,
}: {
  sections: SidebarSection[];
  current: string;
  onNavigate: (id: string) => void;
  onToggleTheme: () => void;
}) {
  const item = (id: string, icon: LucideIcon, label: string) => (
    <NavItem id={id} icon={icon} label={label} current={current} onPress={() => onNavigate(id)} />
  );
  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-e border-(--sidebar-border) bg-(--sidebar-bg) px-3 py-4">
      <div className="mb-4 flex items-center gap-3 px-1">
        <span className="grid size-10 place-items-center rounded-xl bg-(--sidebar-active) text-(--sidebar-fg)">
          <BookOpen size={22} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div>
          <div className="font-display text-[16px] font-bold text-(--sidebar-fg)">בית מדרש</div>
          <div className="text-[12px] text-(--sidebar-fg-dim)">סביבת לימוד אישית</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto">
        <GroupLabel>אישי</GroupLabel>
        {item("home", Home, "בית")}
        {item("plan", CalendarDays, "סדר יום")}
        {item("tracks", Target, "מסלולים")}
        {item("videos", Clapperboard, "הספרייה")}
        {item("notes", PenLine, "המחברת")}

        <div className="my-2 h-px bg-(--sidebar-border)" />
        <GroupLabel>ארכיון מניטו</GroupLabel>
        {sections.map((s, i) => (
          <NavItem
            key={s.title}
            id={`section-${i}`}
            icon={SECTION_ICONS[s.icon] ?? FolderOpen}
            label={s.title}
            current={current}
            onPress={() => onNavigate(`section-${i}`)}
          />
        ))}

        <div className="my-2 h-px bg-(--sidebar-border)" />
        {item("manage", Settings, "הגדרות")}
      </nav>

      <div className="mt-3 border-t border-(--sidebar-border) pt-3">
        <button
          type="button"
          onClick={onToggleTheme}
          title="מצב כהה / בהיר"
          aria-label="מצב כהה / בהיר"
          className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] text-(--sidebar-fg-dim) transition-colors hover:bg-(--sidebar-active) hover:text-(--sidebar-fg)"
        >
          <SunMoon size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>מצב כהה / בהיר</span>
        </button>
      </div>
    </aside>
  );
}
