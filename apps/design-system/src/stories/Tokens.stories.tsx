import type { Meta, StoryObj } from "@storybook/react-vite";

const meta: Meta = { title: "Design/Tokens", parameters: { layout: "padded" } };
export default meta;

const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];
const INK = STEPS;
const AMBER = STEPS;
const SEFER = STEPS;
const TEKHELET = STEPS;
const GOLD = STEPS;

function Swatch({ name, cssVar }: { name: string; cssVar: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="h-12 rounded-md border border-(--border)" style={{ background: `var(${cssVar})` }} />
      <div className="text-[11px] text-(--muted)">{name}</div>
    </div>
  );
}

function Row({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-8">
      <h2 className="mb-3 text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/* A palette family owns several scales; the group heading says which palette. */
function GroupHeading({ title, note }: { title: string; note: string }) {
  return (
    <div className="mb-4 flex items-baseline gap-2 border-b border-(--separator) pb-2">
      <h2 className="text-xl font-bold">{title}</h2>
      <span className="text-[12px] text-(--muted)">{note}</span>
    </div>
  );
}

function Scale({ prefix, steps }: { prefix: string; steps: number[] }) {
  return (
    <div className="grid grid-cols-11 gap-2">
      {steps.map((n) => <Swatch key={n} name={`${prefix}-${n}`} cssVar={`--color-${prefix}-${n}`} />)}
    </div>
  );
}

export const Palette: StoryObj = {
  render: () => (
    <div className="max-w-4xl">
      <GroupHeading title="sepia (נוכחי)" note="הפלטה של האפליקציה היום — דיו חם + ענבר" />
      <Row title="סקאלת דיו (ink)">
        <Scale prefix="ink" steps={INK} />
      </Row>
      <Row title="סקאלת ענבר (amber)">
        <Scale prefix="amber" steps={AMBER} />
      </Row>

      <GroupHeading title="ink (מוצע)" note="נייר + תכלת + זהב" />
      <Row title="סקאלת נייר (sefer)">
        <Scale prefix="sefer" steps={SEFER} />
      </Row>
      <Row title="תכלת (tekhelet)">
        <Scale prefix="tekhelet" steps={TEKHELET} />
      </Row>
      <Row title="זהב (gold)">
        <Scale prefix="gold" steps={GOLD} />
      </Row>

      <GroupHeading title="משותף" note="סטטוס וטוקנים סמנטיים" />
      <Row title="סטטוס">
        <div className="grid grid-cols-6 gap-2">
          {["red-400", "red-500", "red-600", "green-400", "green-500", "green-600"].map((n) => (
            <Swatch key={n} name={n} cssVar={`--color-${n}`} />
          ))}
        </div>
      </Row>
      <Row title="טוקנים סמנטיים (משתנים לפי palette × light / dark)">
        <div className="grid grid-cols-6 gap-2">
          {[
            "background", "surface", "surface-secondary", "surface-tertiary", "overlay", "border",
            "separator", "muted", "foreground", "accent", "focus", "default",
            "danger", "success", "warning", "progress-fill", "progress-track", "done",
            "sidebar-bg", "sidebar-active", "sidebar-fg", "sidebar-fg-dim", "sidebar-border",
            "field-background", "field-placeholder",
          ].map((n) => <Swatch key={n} name={n} cssVar={`--${n}`} />)}
        </div>
      </Row>
    </div>
  ),
};

/* ---------- Palette comparison ----------
   Every cell re-declares the semantic vars via data-palette × data-theme, so the
   same markup renders four ways. Tokens only — no component imports, so this
   story can't drift with the component library. */

function MiniNavRow({ label, active = false }: { label: string; active?: boolean }) {
  return (
    <div
      className={
        active
          ? "rounded-md bg-(--sidebar-active) px-2 py-1 text-[11px] text-(--sidebar-fg)"
          : "rounded-md px-2 py-1 text-[11px] text-(--sidebar-fg-dim)"
      }
    >
      {label}
    </div>
  );
}

function MiniMockup() {
  return (
    <div className="flex gap-3">
      <div className="flex w-28 shrink-0 flex-col gap-1 rounded-(--radius) border border-(--sidebar-border) bg-(--sidebar-bg) p-2 text-(--sidebar-fg)">
        <div className="px-2 pb-1 text-[10px] font-semibold text-(--sidebar-fg-dim)">הלימוד שלי</div>
        <MiniNavRow label="כוזרי" active />
        <MiniNavRow label="מועדים" />
        <MiniNavRow label="חיפוש" />
      </div>

      <div className="min-w-0 flex-1 rounded-(--radius) border border-(--border) bg-(--surface) p-3">
        <div className="font-display text-[15px] font-bold">כוזרי — שיעור 2</div>
        <div className="mt-1 text-[11px] text-(--muted)">נותרו 31 דק׳</div>

        <div className="mt-2 h-[5px] overflow-hidden rounded-full bg-(--progress-track)">
          <div className="h-full w-[60%] rounded-full bg-(--progress-fill)" />
        </div>

        <div className="mt-2 flex items-center gap-1 text-[11px] text-(--done)">
          <span aria-hidden>✓</span>
          <span>הושלם</span>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          <span className="rounded-md bg-(--accent) px-2 py-1 text-[11px] text-(--accent-foreground)">נגן הכל</span>
          <span className="rounded-md border border-(--border) px-2 py-1 text-[11px] text-(--muted)">עריכה</span>
          <span className="rounded-md border border-(--danger) px-2 py-1 text-[11px] text-(--danger)">מחק</span>
        </div>
      </div>
    </div>
  );
}

function Cell({ caption, palette, theme }: { caption: string; palette?: "ink"; theme: "light" | "dark" }) {
  return (
    <div
      data-palette={palette}
      data-theme={theme}
      className="rounded-(--radius) border border-(--border) bg-(--background) p-5 text-(--foreground)"
    >
      <div className="mb-3 text-[11px] font-semibold tracking-wide text-(--muted)">{caption}</div>
      <MiniMockup />
    </div>
  );
}

export const Comparison: StoryObj = {
  name: "Palette comparison",
  parameters: { layout: "fullscreen" },
  render: () => (
    <div className="grid grid-cols-2 gap-4 p-4">
      <Cell caption="Sepia · light" theme="light" />
      <Cell caption="Sepia · dark" theme="dark" />
      <Cell caption="Ink · light" palette="ink" theme="light" />
      <Cell caption="Ink · dark" palette="ink" theme="dark" />
    </div>
  ),
};

const SAMPLE = "אמר רבי חנינא: הכל בידי שמים חוץ מיראת שמים";

export const Typography: StoryObj = {
  render: () => (
    <div className="max-w-3xl">
      <Row title="כותרות (עוקבות אחרי בורר הפונטים בסרגל)">
        <h1 className="text-[28px] font-bold leading-tight">{SAMPLE}</h1>
        <h2 className="mt-3 text-[20px] font-semibold">{SAMPLE}</h2>
        <h3 className="mt-3 text-[16px] font-semibold">{SAMPLE}</h3>
      </Row>
      <Row title="גופן ממשק (Heebo) — הגדלים שבשימוש היום">
        {[16, 15, 14.5, 14, 13, 12.5, 12].map((px) => (
          <div key={px} className="flex items-baseline gap-4 py-1">
            <span className="w-12 text-[11px] text-(--muted)">{px}px</span>
            <span style={{ fontSize: px }}>{SAMPLE} — 0123456789 abc</span>
          </div>
        ))}
      </Row>
      <Row title="פסקה">
        <p className="max-w-[62ch] text-[14px] leading-relaxed">
          זהו טקסט קריאה ארוך, כמו תמלול או הערה במחברת. רוחב שורה מוגבל לכ־62 תווים כדי שהעין תמצא את תחילת
          השורה הבאה בלי מאמץ. הרווח בין השורות מעט גדול מהרגיל, כי בעברית האותיות רחבות ונמוכות.
        </p>
      </Row>
    </div>
  ),
};

export const Shapes: StoryObj = {
  render: () => (
    <div className="flex flex-wrap gap-6">
      {["rounded-sm", "rounded", "rounded-md", "rounded-lg", "rounded-xl", "rounded-(--radius)", "rounded-full"].map((r) => (
        <div key={r} className="flex flex-col items-center gap-2">
          <div className={`size-16 border border-(--border) bg-(--surface) ${r}`} />
          <span className="text-[11px] text-(--muted)">{r}</span>
        </div>
      ))}
    </div>
  ),
};
