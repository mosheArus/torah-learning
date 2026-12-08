import { artwork } from "../lib/artwork";
import { MagenDavid } from "./MagenDavid";

interface IllustratedHeaderProps {
  title: string;
  subtitle: string;
  caption: string;
  variant: "journey" | "paper";
}

export function IllustratedHeader({ title, subtitle, caption, variant }: IllustratedHeaderProps) {
  const copy = (
    <div className="illustrated-panel__copy">
      <p className="mb-3 flex items-center gap-2 text-[12px] font-medium text-(--muted)">
        <MagenDavid size={17} className="shrink-0 text-(--progress-fill)" />
        {caption}
      </p>
      <h1 className="text-[34px] font-bold leading-tight">{title}</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-(--muted)">{subtitle}</p>
    </div>
  );

  if (variant === "paper") {
    return (
      <header className="illustrated-panel illustrated-panel--paper mb-7 rounded-2xl border border-(--border) bg-(--surface)">
        <img src={artwork.paper} alt="" width={1376} height={768} decoding="async" className="illustrated-paper" />
        {copy}
      </header>
    );
  }

  return (
    <header className="illustrated-panel mb-7 rounded-2xl border border-(--border) bg-(--surface)">
      <div className="illustrated-panel__layout">
        {copy}
        <div className="illustrated-panel__art illustrated-panel__art--journey">
          <img src={artwork.journey} alt="" width={1376} height={768} decoding="async" />
        </div>
      </div>
    </header>
  );
}
