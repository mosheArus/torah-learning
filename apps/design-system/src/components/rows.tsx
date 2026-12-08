// The two workhorse layouts of the whole app, rebuilt with HeroUI parts but
// keeping the vanilla client's structure: a series/pack card with a bottom
// progress sliver, and a lesson row with play button, title, progress and
// trailing actions. Both take pct 0–100 from lib/progress.js pctFromRaw — the
// single percent formula for every surface.

import type { ReactNode } from "react";
import { ProgressBar } from "@heroui/react";
import type { LucideIcon } from "lucide-react";
import { Clapperboard, Headphones, BookOpen, FileText, FolderOpen, Play, ExternalLink, Check } from "lucide-react";

// Series kinds map to Lucide line icons tinted by the tokens — never emoji,
// whose own colors fight the palette and render differently per OS.
const SERIES_ICONS: Record<string, LucideIcon> = {
  video: Clapperboard,
  audio: Headphones,
  book: BookOpen,
  article: FileText,
};

export function ProgressSliver({ pct, done }: { pct: number; done?: boolean }) {
  return (
    <ProgressBar value={pct} aria-label="התקדמות" className="w-full">
      <ProgressBar.Track className="h-[5px] rounded-full bg-(--progress-track)">
        <ProgressBar.Fill
          className={done ? "bg-(--done)" : "bg-(--progress-fill)"}
          style={{ transition: "width .35s ease" }}
        />
      </ProgressBar.Track>
    </ProgressBar>
  );
}

// `remove` is an optional trash action shown on hover. `selected` (boolean, not
// undefined) puts the card in library-edit mode: clicking toggles selection
// instead of navigating, announced via aria-pressed. `icon` is a kind key
// ("video", "audio", "book", "article"), resolved through SERIES_ICONS.
export function SeriesCard({
  icon,
  title,
  count,
  pct,
  done,
  onOpen,
  remove,
  selected,
}: {
  icon: string;
  title: string;
  count: string;
  pct: number;
  done?: boolean;
  onOpen: () => void;
  remove?: { label: string; run: () => void };
  selected?: boolean;
}) {
  const selectable = selected !== undefined;
  const KindIcon = SERIES_ICONS[icon] ?? FolderOpen;
  return (
    <div className="group relative">
      <button
        type="button"
        onClick={onOpen}
        aria-pressed={selectable ? selected : undefined}
        className={
          "flex w-full flex-col gap-2 rounded-(--radius) border bg-(--surface) p-5 text-start transition-shadow hover:shadow-md " +
          (selectable && selected
            ? "border-(--progress-fill) ring-2 ring-(--progress-fill)/40"
            : "border-(--border)")
        }
      >
        <div className="grid size-9 place-items-center rounded-lg bg-(--surface-secondary) text-(--accent)">
          <KindIcon size={18} strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <div className="truncate font-semibold">{title}</div>
          <div className="text-[13px] text-(--muted)">{count}</div>
        </div>
        <ProgressSliver pct={pct} done={done || pct >= 100} />
      </button>
      {remove && (
        <button
          type="button"
          title={remove.label}
          aria-label={remove.label}
          onClick={(e) => {
            e.stopPropagation();
            remove.run();
          }}
          className="absolute top-2 start-2 grid size-7 place-items-center rounded-md text-(--muted) opacity-0 transition-opacity group-hover:opacity-100 hover:text-(--danger)"
        >
          <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
            <path
              fill="currentColor"
              d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z"
            />
          </svg>
        </button>
      )}
    </div>
  );
}

export function LessonRow({
  title,
  onOpen,
  pct = 0,
  done,
  statusText,
  isLink,
  actions,
}: {
  title: string;
  onOpen: () => void;
  pct?: number;
  done?: boolean;
  statusText?: string;
  isLink?: boolean;
  actions?: ReactNode;
}) {
  return (
    <div className="group flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-(--surface-secondary)">
      <button
        type="button"
        onClick={onOpen}
        title={isLink ? "פתח במניטו" : "נגן"}
        aria-label={isLink ? "פתח במניטו" : "נגן"}
        className="grid size-8 shrink-0 place-items-center rounded-full border border-(--border) bg-(--surface) text-[13px] transition-colors hover:border-(--progress-fill) hover:text-(--progress-fill)"
      >
        {isLink ? (
          <ExternalLink size={14} strokeWidth={1.75} aria-hidden="true" />
        ) : (
          <Play size={13} strokeWidth={1.75} fill="currentColor" aria-hidden="true" />
        )}
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-start">
        <div className="truncate text-[14.5px]">{title}</div>
        {pct > 0 && (
          <div className="mt-1.5 max-w-72">
            <ProgressSliver pct={pct} done={done} />
          </div>
        )}
      </button>
      {statusText && <span className="shrink-0 text-[13px] text-(--muted)">{statusText}</span>}
      {done && <Check size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-(--done)" />}
      {actions && (
        <span className="flex shrink-0 gap-1 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
          {actions}
        </span>
      )}
    </div>
  );
}

export function ViewHeader({ title, sub, trailing }: { title: string; sub?: string; trailing?: ReactNode }) {
  return (
    <div className="mb-7 flex items-end justify-between gap-4 border-b border-(--separator) pb-4">
      <div>
        <h1 className="font-display text-[30px] font-bold leading-tight">{title}</h1>
        {sub && <div className="mt-1 text-[13px] text-(--muted)">{sub}</div>}
      </div>
      {trailing}
    </div>
  );
}

// The small toolbar button used above lists — primary, danger and active looks.
export function ToolButton({
  label,
  onPress,
  primary,
  danger,
  active,
}: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  danger?: boolean;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onPress}
      className={
        "rounded-lg border px-3 py-1.5 text-[13px] transition-colors " +
        (primary
          ? "border-(--accent) bg-(--accent) text-(--accent-foreground) hover:opacity-90"
          : danger
            ? "border-(--danger) text-(--danger) hover:bg-(--danger) hover:text-(--danger-foreground)"
            : active
              ? "border-(--progress-fill) text-(--progress-fill)"
              : "border-(--border) text-(--muted) hover:border-(--progress-fill) hover:text-(--progress-fill)")
      }
    >
      {label}
    </button>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-(--radius) border border-dashed border-(--border) p-8 text-center text-(--muted)">
      {children}
    </div>
  );
}
