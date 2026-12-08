// The two workhorse layouts of the whole app, rebuilt with HeroUI parts but
// keeping the vanilla client's structure: a series/pack card with a bottom
// progress sliver, and a lesson row with play button, title, progress and
// trailing actions. Both take pct 0–100 from lib/progress.js pctFromRaw — the
// single percent formula for every surface.

import type { ReactNode } from "react";
import { ProgressBar } from "@heroui/react";
import type { LucideIcon } from "lucide-react";
import { Clapperboard, Headphones, BookOpen, FileText, FolderOpen, ListMusic, Play, ExternalLink, Check, Star } from "lucide-react";
import { editSeriesDetails, useSeriesDetails } from "../learning/seriesDetails";
import { MagenDavid } from "./MagenDavid";
import { lessonTitle } from "../lib/lessonTitle";
import { paperSurfaceStyle } from "../lib/artwork";

// Series kinds map to Lucide line icons tinted by the tokens — never emoji,
// whose own colors fight the palette and render differently per OS.
const SERIES_ICONS: Record<string, LucideIcon> = {
  video: Clapperboard,
  audio: Headphones,
  book: BookOpen,
  article: FileText,
  playlist: ListMusic,
  collection: FolderOpen,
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
  detailsKey,
  duration,
  favorite,
}: {
  icon: string;
  title: string;
  count: string;
  pct: number;
  done?: boolean;
  onOpen: () => void;
  remove?: { label: string; run: () => void };
  selected?: boolean;
  detailsKey?: string;
  duration?: string;
  favorite?: { active: boolean; onToggle: () => void };
}) {
  const selectable = selected !== undefined;
  const KindIcon = SERIES_ICONS[icon] ?? FolderOpen;
  const details = useSeriesDetails(detailsKey);
  return (
    <div className="group relative flex h-full flex-col">
      <button
        type="button"
        onClick={onOpen}
        aria-pressed={selectable ? selected : undefined}
        style={paperSurfaceStyle}
        className={
          "paper-surface paper-card series-card flex w-full flex-1 flex-col overflow-hidden rounded-(--radius) border bg-(--surface) text-start focus-visible:outline-2 focus-visible:outline-(--focus) " +
          (remove ? "series-card--removable " : "") +
          (selectable && selected
            ? "border-(--progress-fill) ring-2 ring-(--progress-fill)/40"
            : "border-(--border)")
        }
      >
        <span className="series-card__bookmark" aria-hidden="true">
          <MagenDavid size={11} className="series-card__bookmark-mark" />
        </span>
        <div data-kind={icon} className="series-cover series-card__header flex w-full items-center justify-end gap-3 text-(--accent)">
          <span className="series-card__icons">
            <span className="series-card__kind-icon"><KindIcon size={18} strokeWidth={1.65} aria-hidden="true" /></span>
          </span>
        </div>
        <div className="paper-card__body series-card__body flex w-full flex-1 flex-col gap-3">
          <div className="min-w-0 flex-1">
            <div className="series-card__title font-display font-semibold leading-snug wrap-break-word">{title}</div>
            {details?.teacher && <p className="mt-2 text-[13px] text-(--muted)">{details.teacher}</p>}
            {(details?.topic || details?.level) && <div className="mt-2 flex flex-wrap gap-1.5">{[details.topic, details.level].filter(Boolean).map((label, i) => <span key={i} className="series-card__tag">{label}</span>)}</div>}
          </div>
          {duration && <p className="text-[12px] text-(--muted)">{duration}</p>}
          <div className="series-card__progress">
            <div className="mb-2 flex items-baseline justify-between gap-2 text-[12px] text-(--muted)">
              <span>{count}</span>
              <strong className="series-card__percent">{Math.round(pct)}%</strong>
            </div>
            <ProgressSliver pct={pct} done={done || pct >= 100} />
          </div>
        </div>
      </button>
      {favorite && (
        <button
          type="button"
          title={favorite.active ? "הסר מהמועדפים" : "הוסף למועדפים"}
          aria-label={favorite.active ? `הסר את ${title} מהמועדפים` : `הוסף את ${title} למועדפים`}
          aria-pressed={favorite.active}
          onClick={(e) => {
            e.stopPropagation();
            void favorite.onToggle();
          }}
          className={
            "series-card__favorite absolute grid size-8 place-items-center rounded-full border transition-colors " +
            (favorite.active
              ? "border-(--flame) bg-(--surface) text-(--flame)"
              : "border-(--border) bg-(--surface) text-(--muted) hover:border-(--flame) hover:text-(--flame)")
          }
        >
          <Star size={16} strokeWidth={1.8} fill={favorite.active ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      )}
      {detailsKey && !selectable && <button type="button" onClick={() => void editSeriesDetails(detailsKey, title)} aria-label={`ערוך פרטי סדרה: ${title}`}
        className="mt-1 self-start rounded px-1 py-1 text-[12px] text-(--muted) hover:text-(--link) focus-visible:outline-2 focus-visible:outline-(--focus)">
        {details?.teacher || details?.topic || details?.level ? "ערוך פרטים" : "+ רב, נושא ורמת לימוד"}
      </button>}
      {remove && (
        <button
          type="button"
          title={remove.label}
          aria-label={remove.label}
          onClick={(e) => {
            e.stopPropagation();
            remove.run();
          }}
          className="series-card__remove absolute grid size-7 place-items-center rounded-md text-(--muted) opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 hover:text-(--danger)"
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
  number,
  titlePrefix,
  onOpen,
  pct = 0,
  done,
  statusText,
  duration,
  isLink,
  actions,
}: {
  title: string;
  number?: number;
  seriesTitle?: string | null;
  titlePrefix?: string | null;
  onOpen: () => void;
  pct?: number;
  done?: boolean;
  statusText?: string;
  duration?: string;
  isLink?: boolean;
  actions?: ReactNode;
}) {
  const displayTitle = lessonTitle(title, number);

  return (
    <div style={paperSurfaceStyle} className="paper-surface paper-row group flex items-center gap-3 rounded-lg border border-(--border)/60 bg-(--surface) px-2 py-1.5 hover:bg-(--surface-secondary)">
      {number && (
        <span
          className="grid size-7 shrink-0 place-items-center rounded-full bg-(--surface-secondary) text-[12px] font-semibold tabular-nums text-(--muted)"
          aria-label={`מספר שיעור ${number}`}
          title={`שיעור ${number}`}
          dir="ltr"
        >
          {number}
        </span>
      )}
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
      <button type="button" onClick={onOpen} aria-label={displayTitle} className="min-w-0 flex-1 text-start">
        <div className="text-[14.5px] leading-snug wrap-break-word">{displayTitle}</div>
        {titlePrefix && !displayTitle.includes(titlePrefix) && (
          <div className="mt-0.5 text-[12px] text-(--muted)">{titlePrefix}</div>
        )}
        {pct > 0 && (
          <div className="mt-1.5 max-w-72">
            <ProgressSliver pct={pct} done={done} />
          </div>
        )}
      </button>
      {duration && <span className="shrink-0 text-[13px] text-(--muted)">{duration}</span>}
      {statusText && <span className="shrink-0 text-[13px] text-(--muted)">{statusText}</span>}
      {done && <Check size={16} strokeWidth={1.75} aria-hidden="true" className="shrink-0 text-(--done)" />}
      {actions && (
        <span className="flex shrink-0 gap-1">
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
        <div className="flex items-center gap-3"><MagenDavid size={25} className="shrink-0 text-(--progress-fill)" /><h1 className="font-display text-[30px] font-bold leading-tight">{title}</h1></div>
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
