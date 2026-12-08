// The תמלול section of הגדרות: what the app found out about this computer, the
// model it will transcribe with, and the disk state of each model.
//
// A verbatim copy of apps/web/src/settings/TranscriptionPanel.tsx — only the
// four import paths at the top differ, so a change here is a change there.
//
// PRESENTATIONAL ONLY — no fetching, no stores, no ../api. Everything arrives
// as props so apps/design-system can render the same file against mock
// profiles (a Mac, a CUDA box, an old laptop, a machine without Python) by
// swapping nothing but the import paths at the top.

import type { ReactNode } from "react";
import { Spinner, Switch } from "@heroui/react";
import type { LucideIcon } from "lucide-react";
import {
  Ban,
  Check,
  Cpu,
  Download,
  HardDrive,
  RefreshCw,
  TriangleAlert,
  Zap,
} from "lucide-react";
import { ToolButton, EmptyState } from "./rows";
import { IconButton } from "./icons";
import {
  formatBytes,
  engineLine,
  machineSubtitle,
  machineTitle,
  type HardwareReport,
  type ModelStatus,
} from "../mock/hardware";

export interface TranscriptionPanelProps {
  report: HardwareReport | null;
  loading: boolean;
  error: string | null;
  busy: boolean;
  onRefresh: () => void;
  onSetAuto: (auto: boolean) => void;
  onChooseModel: (id: string) => void;
  onDownload: (id: string) => void;
  onDelete: (id: string) => void;
}

// ToolButton takes a plain label; these actions read much better with their
// icon inside the button, so the panel keeps a local twin with the same look.
function ActionButton({
  label,
  icon: Icon,
  onPress,
  disabled,
  pending,
}: {
  label: string;
  icon: LucideIcon;
  onPress: () => void;
  disabled?: boolean;
  pending?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled || pending}
      onClick={(e) => {
        e.stopPropagation();
        onPress();
      }}
      className="flex shrink-0 items-center gap-1.5 rounded-lg border border-(--border) px-2.5 py-1 text-[12.5px] text-(--muted) transition-colors hover:border-(--progress-fill) hover:text-(--progress-fill) disabled:cursor-not-allowed disabled:opacity-50"
    >
      {pending ? (
        <Spinner size="sm" aria-hidden="true" />
      ) : (
        <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
      )}
      {label}
    </button>
  );
}

type ChipTone = "muted" | "gold" | "warning";

const CHIP_TONES: Record<ChipTone, string> = {
  muted: "border-(--border) text-(--muted)",
  gold: "border-(--progress-fill)/50 bg-(--progress-fill)/10 text-(--progress-fill)",
  warning: "border-(--warning)/60 text-(--warning)",
};

function Chip({ tone = "muted", children }: { tone?: ChipTone; children: ReactNode }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[11.5px] leading-5 ${CHIP_TONES[tone]}`}>
      {children}
    </span>
  );
}

// Latin and numbers keep their own direction so "32 GB" and "faster-whisper
// 1.2.1" don't come out reversed inside the RTL page.
function Ltr({ children }: { children: ReactNode }) {
  return (
    <span dir="ltr" className="inline-block">
      {children}
    </span>
  );
}

function MachineCard({
  report,
  loading,
  onRefresh,
}: {
  report: HardwareReport;
  loading: boolean;
  onRefresh: () => void;
}) {
  const { runtime } = report;
  const Icon: LucideIcon = report.current.device === "cuda" ? Zap : Cpu;
  return (
    <div className="rounded-(--radius) border border-(--border) bg-(--surface) p-4">
      <div className="flex items-start gap-3">
        <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-(--surface-secondary) text-(--accent)">
          <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[14.5px] font-semibold">{machineTitle(report)}</div>
          <div className="mt-0.5 text-[13px] text-(--muted)">{machineSubtitle(report)}</div>
          <div className="mt-1.5 text-[13px] leading-relaxed">{engineLine(report)}</div>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {runtime.fasterWhisper && (
              <Chip>
                <Ltr>faster-whisper {runtime.fasterWhisper}</Ltr>
              </Chip>
            )}
            <Chip tone={runtime.cuda ? "gold" : "muted"}>{runtime.cuda ? "CUDA זמין" : "CUDA לא זמין"}</Chip>
          </div>
        </div>
        <ActionButton label="בדוק שוב" icon={RefreshCw} onPress={onRefresh} pending={loading} />
      </div>

      {runtime.error && (
        <div className="mt-3 rounded-lg border border-(--warning)/60 bg-(--surface-secondary) p-3 text-[13px] leading-relaxed text-(--warning)">
          <p className="m-0">סביבת התמלול (Python) לא נמצאה או חסרה חבילות. הפעל בתיקיית הפרויקט:</p>
          <code
            dir="ltr"
            className="mt-2 block overflow-x-auto rounded-md bg-(--surface) px-2.5 py-1.5 text-[12.5px] text-(--foreground)"
          >
            python3 -m venv .venv &amp;&amp; .venv/bin/pip install -r scripts/requirements.txt
          </code>
        </div>
      )}
    </div>
  );
}

function FitLine({ model }: { model: ModelStatus }) {
  if (model.fit === "no")
    return (
      <div className="flex items-start gap-1.5 text-[12.5px] text-(--danger)">
        <Ban size={14} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>{model.fitReason}</span>
      </div>
    );
  if (model.fit === "slow")
    return (
      <div className="flex items-start gap-1.5 text-[12.5px] text-(--warning)">
        <TriangleAlert size={14} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
        <span>
          יעבוד, אבל לאט · {model.estimate} (הערכה)
        </span>
      </div>
    );
  return (
    <div className="flex items-start gap-1.5 text-[12.5px] text-(--done)">
      <Check size={14} strokeWidth={1.75} aria-hidden="true" className="mt-0.5 shrink-0" />
      <span>מתאים · {model.estimate} (הערכה)</span>
    </div>
  );
}

function StorageLine({
  model,
  isCurrent,
  busy,
  onDownload,
  onDelete,
}: {
  model: ModelStatus;
  isCurrent: boolean;
  busy: boolean;
  onDownload: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const { download } = model;
  return (
    <div className="mt-2 flex min-h-8 items-center gap-2 border-t border-(--separator) pt-2 text-[12.5px] leading-snug text-(--muted)">
      <HardDrive size={14} strokeWidth={1.75} aria-hidden="true" className="shrink-0" />
      {download.status === "running" ? (
        <>
          <Spinner size="sm" aria-hidden="true" />
          <span>מוריד…</span>
        </>
      ) : download.status === "error" ? (
        <>
          <span className="flex-1 text-(--danger)">ההורדה נכשלה</span>
          <ActionButton label="נסה שוב" icon={RefreshCw} onPress={() => onDownload(model.id)} disabled={busy} />
        </>
      ) : model.cached ? (
        <>
          <span className="flex-1">
            מותקן · <Ltr>{formatBytes(model.cachedBytes ?? model.sizeBytes)}</Ltr>
          </span>
          {!isCurrent && (
            <IconButton
              action={{
                label: "מחק מהדיסק",
                icon: "trash",
                danger: true,
                disabled: busy,
                run: () => onDelete(model.id),
              }}
            />
          )}
        </>
      ) : (
        <>
          <span className="flex-1">
            יורד בתמלול הראשון · <Ltr>{formatBytes(model.sizeBytes)}</Ltr>
          </span>
          <ActionButton
            label="הורד עכשיו"
            icon={Download}
            onPress={() => onDownload(model.id)}
            disabled={busy}
          />
        </>
      )}
    </div>
  );
}

function ModelCard({
  model,
  isCurrent,
  isRecommended,
  auto,
  busy,
  onChoose,
  onDownload,
  onDelete,
}: {
  model: ModelStatus;
  isCurrent: boolean;
  isRecommended: boolean;
  auto: boolean;
  busy: boolean;
  onChoose: (id: string) => void;
  onDownload: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  // With auto on, the cards still report their state but the choice is the
  // app's; a model that cannot run here is never selectable.
  const selectable = !auto && model.fit !== "no";
  const ring = auto
    ? isRecommended
      ? " ring-2 ring-(--progress-fill)"
      : ""
    : isCurrent
      ? " border-(--accent) ring-2 ring-(--accent)"
      : "";

  return (
    <div
      role="radio"
      aria-checked={isCurrent}
      aria-disabled={!selectable}
      tabIndex={selectable ? 0 : -1}
      onClick={selectable ? () => onChoose(model.id) : undefined}
      onKeyDown={
        selectable
          ? (e) => {
              if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                onChoose(model.id);
              }
            }
          : undefined
      }
      className={
        "flex flex-col rounded-(--radius) border border-(--border) bg-(--surface) p-4 transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-(--focus) " +
        (selectable ? "cursor-pointer hover:shadow-md " : "") +
        (auto || model.fit === "no" ? "opacity-70 " : "") +
        ring
      }
    >
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[14px] font-semibold">{model.name}</span>
        <span dir="ltr" className="text-[12.5px] text-(--muted)">
          {model.label}
        </span>
      </div>

      <p className="mt-1.5 mb-0 flex-1 text-[12.5px] leading-relaxed text-(--muted)">{model.description}</p>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {isRecommended && <Chip tone="gold">מומלץ למחשב הזה</Chip>}
        {model.hebrewTuned ? (
          <Chip>מכוון לעברית</Chip>
        ) : (
          <Chip tone="warning">
            <TriangleAlert
              size={12}
              strokeWidth={2}
              aria-hidden="true"
              className="me-1 inline-block align-[-1px]"
            />
            לא מכוון לעברית
          </Chip>
        )}
      </div>

      <div className="mt-2.5">
        <FitLine model={model} />
      </div>

      <StorageLine
        model={model}
        isCurrent={isCurrent}
        busy={busy}
        onDownload={onDownload}
        onDelete={onDelete}
      />
    </div>
  );
}

export function TranscriptionPanel({
  report,
  loading,
  error,
  busy,
  onRefresh,
  onSetAuto,
  onChooseModel,
  onDownload,
  onDelete,
}: TranscriptionPanelProps) {
  if (!report) {
    if (loading)
      return (
        <div className="flex items-center gap-2 rounded-(--radius) border border-(--border) bg-(--surface) p-4 text-[13px] text-(--muted)">
          <Spinner size="sm" aria-hidden="true" />
          בודק את המחשב…
        </div>
      );
    if (error)
      return (
        <EmptyState>
          <div>לא הצלחתי לבדוק את המחשב</div>
          <div className="mt-3 flex justify-center">
            <ToolButton label="נסה שוב" onPress={onRefresh} />
          </div>
        </EmptyState>
      );
    return null;
  }

  // No optimistic state: the container re-fetches after every mutation and
  // `busy` keeps the controls quiet in between.
  const auto = report.current.auto;
  const recommended = report.models.find((m) => m.id === report.recommendation.model);

  return (
    <div className="flex max-w-5xl flex-col gap-3">
      <MachineCard report={report} loading={loading} onRefresh={onRefresh} />

      <div className="rounded-(--radius) border border-(--border) bg-(--surface) p-4">
        <Switch
          isSelected={auto}
          isDisabled={busy}
          onChange={(next: boolean) => onSetAuto(next)}
        >
          <Switch.Content className="flex items-center gap-2.5">
            <Switch.Control>
              <Switch.Thumb />
            </Switch.Control>
            <span className="text-[14px] font-medium">בחירה אוטומטית לפי המחשב</span>
          </Switch.Content>
        </Switch>
        {recommended && (
          <p className="mt-2 mb-0 text-[12.5px] leading-relaxed text-(--muted)">
            האפליקציה בחרה: {recommended.name} — <span dir="ltr">{recommended.label}</span>.{" "}
            {report.recommendation.reason}
          </p>
        )}
      </div>

      <div role="radiogroup" aria-label="מודל התמלול" className="grid gap-3 lg:grid-cols-3">
        {report.models.map((model) => (
          <ModelCard
            key={model.id}
            model={model}
            isCurrent={model.id === report.current.model}
            isRecommended={model.id === report.recommendation.model}
            auto={auto}
            busy={busy}
            onChoose={onChooseModel}
            onDownload={onDownload}
            onDelete={onDelete}
          />
        ))}
      </div>

      <p className="mt-0 mb-0 max-w-2xl text-[13px] leading-relaxed text-(--muted)">
        שינוי המודל חל על התמלול הבא. תמלול שכבר רץ ממשיך עם המודל שאיתו התחיל.
      </p>
    </div>
  );
}
