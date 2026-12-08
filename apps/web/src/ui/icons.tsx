// The action-icon set, carried over from the vanilla client. Every row action
// is its own visible icon button (never hidden behind a ⋯ menu), so the
// destructive one always stands apart from the harmless ones.

import { UserRound } from "lucide-react";

export const ICONS: Record<string, string> = {
  check: "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z",
  undo: "M12.5 8c-2.6 0-5 1-6.9 2.6L2 7v9h9l-3.6-3.6A7.9 7.9 0 0 1 12.5 11a8 8 0 0 1 7.6 5.5l2.4-.8A10.6 10.6 0 0 0 12.5 8",
  reset: "M12 5V1L7 6l5 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7",
  hide: "M12 6a9.8 9.8 0 0 1 8.8 5.5 9.9 9.9 0 0 1-2.9 3.5l1.5 1.5A11.8 11.8 0 0 0 23 11.5 11.8 11.8 0 0 0 12 4a11.5 11.5 0 0 0-3.4.5l1.8 1.8A9.8 9.8 0 0 1 12 6M3.4 3 2 4.4l2.7 2.7A11.9 11.9 0 0 0 1 11.5 11.8 11.8 0 0 0 12 19a11.5 11.5 0 0 0 4.2-.8l3.4 3.4 1.4-1.4zm5.1 7.9a3.5 3.5 0 0 0 4.6 4.6z",
  pencil: "M3 17.3V21h3.8L17.8 9.9l-3.7-3.7zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.8z",
  caption: "M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2m-9 7H9.5v-.5h-2v3h2V13H11v1a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1zm7 0h-1.5v-.5h-2v3h2V13H18v1a1 1 0 0 1-1 1h-3a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1h3a1 1 0 0 1 1 1z",
  trash: "M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z",
  download: "M5 20h14v-2H5zm14-9h-4V3H9v8H5l7 7z",
  copy: "M16 1H4a2 2 0 0 0-2 2v14h2V3h12zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2m0 16H8V7h11z",
  close: "M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z",
  restore: "M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 7 7 6.9 6.9 0 0 1-4.9-2l-1.4 1.5A9 9 0 1 0 13 3m-1 5v5l4.3 2.5.7-1.2-3.5-2.1V8z",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16m.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7z",
  playlistAdd: "M14 10H3v2h11zm0-4H3v2h11zm4 8v-4h-2v4h-4v2h4v4h2v-4h4v-2zM3 16h7v-2H3z",
  external: "M14 3v2h3.6l-9.8 9.8 1.4 1.4L19 6.4V10h2V3zM19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2z",
  drag: "M11 18a2 2 0 1 1-4 0 2 2 0 0 1 4 0m-2-8a2 2 0 1 0 0 4 2 2 0 0 0 0-4m0-6a2 2 0 1 0 0 4 2 2 0 0 0 0-4m6 4a2 2 0 1 0 0-4 2 2 0 0 0 0 4m0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4m0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  star: "m12 2.8 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3-4.6-4.5 6.3-.9z",
};

export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  if (name === "voicePerson") return <UserRound size={size} strokeWidth={1.7} aria-hidden="true" />;
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path fill="currentColor" d={ICONS[name] ?? ICONS.close} />
    </svg>
  );
}

export interface RowAction {
  label: string;
  icon: string;
  run: () => void | Promise<void>;
  danger?: boolean;
  active?: boolean;
  disabled?: boolean;
  disabledTitle?: string;
  favorite?: boolean;
  alwaysVisible?: boolean;
}

// The label is the tooltip, since the button itself is only an icon.
export function IconButton({ action }: { action: RowAction }) {
  return (
    <button
      type="button"
      title={action.disabled ? (action.disabledTitle ?? action.label) : action.label}
      aria-label={action.label}
      disabled={action.disabled}
      onClick={(e) => {
        e.stopPropagation();
        void action.run();
      }}
      className={
        "row-action grid size-7 place-items-center rounded-md border transition-colors transition-opacity disabled:cursor-not-allowed disabled:opacity-40 " +
        (action.favorite ? "row-action--favorite row-action--visible " : action.alwaysVisible ? "row-action--visible " : "") +
        (action.danger
          ? "border-transparent text-(--muted) hover:border-(--danger) hover:text-(--danger)"
          : action.favorite && action.active
            ? "border-(--flame) text-(--flame)"
          : action.active
            ? "border-(--progress-fill) text-(--progress-fill)"
            : "border-transparent text-(--muted) hover:border-(--border) hover:text-(--foreground)")
      }
    >
      <Icon name={action.icon} />
    </button>
  );
}
