// One card + queue shell for every kind of background job (downloads,
// transcriptions) — the two lists must stay visually one family.

import type { ReactNode } from "react";
import { IconButton } from "../ui/icons";
import { SETTLED } from "./jobsStore";

export function JobQueue({
  label,
  clearLabel,
  onClear,
  children,
}: {
  label: string;
  clearLabel?: string | null;
  onClear?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="mt-3 rounded-(--radius) border border-(--border) bg-(--surface-secondary) p-3">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[13px] font-semibold text-(--muted)">{label}</span>
        {clearLabel && (
          <button
            type="button"
            onClick={onClear}
            className="text-[12.5px] text-(--muted) underline-offset-2 hover:text-(--danger) hover:underline"
          >
            {clearLabel}
          </button>
        )}
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}

export function JobCard({
  status,
  progress,
  indeterminate = false,
  title,
  tooltip,
  statusText,
  removeLabel,
  onRemove,
}: {
  status: string;
  progress: number;
  indeterminate?: boolean;
  title: string;
  tooltip?: string;
  statusText: string;
  removeLabel: string;
  onRemove: () => void;
}) {
  const settled = SETTLED.has(status);
  return (
    <div
      className={
        "flex items-center gap-3 rounded-lg border bg-(--surface) p-3 " +
        (status === "error"
          ? "border-(--danger)/50"
          : status === "done"
            ? "border-(--done)/50"
            : "border-(--border)")
      }
    >
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium" title={tooltip}>
          {title}
        </div>
        <div className={"text-[12.5px] " + (status === "error" ? "text-(--danger)" : "text-(--muted)")}>
          {statusText}
        </div>
        {!settled && (
          <div
            role="progressbar"
            aria-label={title}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={indeterminate ? undefined : progress}
            aria-valuetext={statusText}
            className="mt-1.5 h-[5px] overflow-hidden rounded-full bg-(--progress-track)"
          >
            <div
              className={"h-full rounded-full bg-(--progress-fill)" + (indeterminate ? " motion-safe:animate-pulse" : "")}
              style={{ width: indeterminate ? "100%" : `${progress || 0}%`, opacity: indeterminate ? 0.35 : 1, transition: "width .35s ease" }}
            />
          </div>
        )}
      </div>
      <IconButton action={{ label: removeLabel, icon: "close", run: onRemove }} />
    </div>
  );
}
