// The dark sidebar — same identity as the vanilla client: dark in both themes,
// two labeled groups (אישי / ארכיון מניטו), catalog sections filled in from the
// live library, הגדרות pinned at the bottom.
//
// Icons are Lucide line icons tinted by the sidebar tokens — never emoji, whose
// own colors fight the palette and render differently per OS.

import { useId, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Home,
  LibraryBig,
  CircleHelp,
  Network,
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
  UserRound,
  ChevronDown,
  ChevronLeft,
} from "lucide-react";

import type { CatalogSection } from "../api";
import { MagenDavid } from "../ui/MagenDavid";
import { go, useRoute, type Route } from "../useRoute";

const SECTION_ICONS: Record<string, LucideIcon> = {
  audio: Headphones,
  video: Video,
  book: BookOpen,
  scroll: ScrollText,
  article: FileText,
  collection: FolderOpen,
};

function activeId(route: Route): string {
  switch (route.view) {
    case "videos":
    case "video-lessons":
    case "playlist":
      return "videos";
    case "section":
    case "series":
      return `section-${route.sectionIndex}`;
    case "search":
      return "";
    default:
      return route.view;
  }
}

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
      aria-label={label}
      title={label}
      aria-current={active ? "page" : undefined}
      className={
        "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-start text-[14px] transition-colors " +
        (active
          ? "bg-(--sidebar-active) font-semibold text-(--sidebar-fg)"
          : "text-(--sidebar-fg-dim) hover:bg-(--sidebar-active)/60 hover:text-(--sidebar-fg)")
      }
    >
      <Icon size={17} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
      <span className="sidebar-label truncate">{label}</span>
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

function ArchiveGroup({ title, storageKey, active, children }: {
  title: string;
  storageKey: string;
  active: boolean;
  children: ReactNode;
}) {
  const contentId = useId();
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem(storageKey) === "true"; }
    catch { return false; }
  });
  const Chevron = collapsed ? ChevronLeft : ChevronDown;

  return (
    <div>
      <button
        type="button"
        aria-expanded={!collapsed}
        aria-controls={contentId}
        aria-label={title}
        title={`${collapsed ? "הרחב" : "כווץ"} את ${title}`}
        onClick={() => {
          const next = !collapsed;
          setCollapsed(next);
          try { localStorage.setItem(storageKey, String(next)); } catch { /* Keep the toggle usable when storage is unavailable. */ }
        }}
        className={
          "flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-start text-[12px] font-medium transition-colors hover:bg-(--sidebar-active)/60 hover:text-(--sidebar-fg) focus-visible:outline-2 focus-visible:outline-(--focus) " +
          (active ? "text-(--sidebar-fg)" : "text-(--sidebar-fg-dim)")
        }
      >
        <span className="sidebar-label">{title}</span>
        <Chevron size={15} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
      </button>
      <div id={contentId} hidden={collapsed}>{children}</div>
    </div>
  );
}

export function Sidebar({
  catalog,
  onToggleTheme,
}: {
  catalog: CatalogSection[];
  onToggleTheme: () => void;
}) {
  const route = useRoute();
  const current = activeId(route);

  const item = (id: string, icon: LucideIcon, label: string, to: Route) => (
    <NavItem id={id} icon={icon} label={label} current={current} onPress={() => go(to)} />
  );

  return (
      <aside className="app-sidebar flex h-full w-60 shrink-0 flex-col border-e border-(--sidebar-border) bg-(--sidebar-bg) px-3 py-4">
      <div className="mb-2 px-2 font-display text-[12px] text-gold-300">בס״ד</div>
      <div className="mb-4 flex items-center gap-3 px-1">
        <span className="grid size-12 place-items-center rounded-xl border border-gold-300/35 bg-(--sidebar-active) text-gold-300">
          <MagenDavid size={30} />
        </span>
        <div className="sidebar-brand-copy">
          <div className="font-display text-[16px] font-bold text-(--sidebar-fg)">בית מדרש</div>
          <div className="text-[12px] text-(--sidebar-fg-dim)">בית של תורה, בקצב שלך</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto">
        <GroupLabel>אישי</GroupLabel>
        {item("home", Home, "בית", { view: "home" })}
        {item("knowledge", Network, "מפת הידע", { view: "knowledge" })}
        {item("voice", UserRound, "הקול שלי", { view: "voice" })}
        {item("plan", CalendarDays, "סדר יום", { view: "plan" })}
        {item("tracks", Target, "מסלולים", { view: "tracks" })}
        {item("videos", Clapperboard, "הספרייה", { view: "videos" })}
        {item("notes", PenLine, "המחברת", { view: "notes" })}
        {item("aids", LibraryBig, "עזרי לימוד", { view: "aids" })}

        <div className="my-2 h-px bg-(--sidebar-border)" />
        <ArchiveGroup title="ארכיון מניטו" storageKey="torah.sidebar.manitou.collapsed" active={current.startsWith("section-")}>
        {catalog.map((section, i) => (
          <NavItem
            key={section.title}
            id={`section-${i}`}
            icon={SECTION_ICONS[section.icon] ?? FolderOpen}
            label={section.title}
            current={current}
            onPress={() => go({ view: "section", sectionIndex: i })}
          />
        ))}
        </ArchiveGroup>

        <div className="my-2 h-px bg-(--sidebar-border)" />
        {item("help", CircleHelp, "עזרה", { view: "help" })}
        {item("manage", Settings, "הגדרות", { view: "manage" })}
      </nav>

      <div className="mt-3 border-t border-(--sidebar-border) pt-3">
        <div className="mb-3 flex items-center gap-3 px-3 text-gold-300/60" aria-hidden="true">
          <span className="h-px flex-1 bg-current opacity-35" /><MagenDavid size={16} /><span className="h-px flex-1 bg-current opacity-35" />
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          title="מצב כהה / בהיר"
          aria-label="מצב כהה / בהיר"
          className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-[13px] text-(--sidebar-fg-dim) transition-colors hover:bg-(--sidebar-active) hover:text-(--sidebar-fg)"
        >
          <SunMoon size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className="sidebar-label">מצב כהה / בהיר</span>
        </button>
      </div>
    </aside>
  );
}
