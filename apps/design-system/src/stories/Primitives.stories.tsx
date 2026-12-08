import type { Meta, StoryObj } from "@storybook/react-vite";
import { SeriesCard, LessonRow, ViewHeader, ToolButton, EmptyState, ProgressSliver } from "../components/rows";
import { IconButton, ICONS } from "../components/icons";
import { series } from "../mock/data";

const meta: Meta = { title: "Primitives" };
export default meta;

const noop = () => {};

export const SeriesCards: StoryObj = {
  render: () => (
    <div className="grid max-w-4xl grid-cols-4 gap-4">
      {series.map((s) => (
        <SeriesCard key={s.title} icon={s.icon} title={s.title} count={s.count} pct={s.pct} done={s.done} onOpen={noop} />
      ))}
      <SeriesCard icon="video" title="עם מחיקה (hover)" count="3 שיעורים" pct={30} onOpen={noop} remove={{ label: "מחק", run: noop }} />
      <SeriesCard icon="video" title="נבחר במצב עריכה" count="3 שיעורים" pct={30} onOpen={noop} selected />
      <SeriesCard icon="video" title="לא נבחר במצב עריכה" count="3 שיעורים" pct={30} onOpen={noop} selected={false} />
    </div>
  ),
};

const actions = (
  <>
    <IconButton action={{ label: "סמן כהושלם", icon: "check", run: noop }} />
    <IconButton action={{ label: "איפה עצרתי", icon: "clock", run: noop, active: true }} />
    <IconButton action={{ label: "הוסף לפלייליסט", icon: "playlistAdd", run: noop }} />
    <IconButton action={{ label: "מחק", icon: "trash", run: noop, danger: true }} />
  </>
);

export const LessonRows: StoryObj = {
  render: () => (
    <div className="max-w-2xl">
      {series[0].lessons.map((l) => (
        <LessonRow key={l.title} title={l.title} onOpen={noop} pct={l.pct} done={l.done} statusText={l.status} actions={actions} />
      ))}
      <LessonRow title="שיעור באתר מניטו (קישור חיצוני)" onOpen={noop} isLink statusText="עצרתי ב-12:30" actions={actions} />
      <LessonRow title="שיעור עם כותרת ארוכה מאוד שנחתכת — כוזרי מאמר שני, על מעלת ארץ ישראל והשפה העברית והמצוות התלויות בארץ" onOpen={noop} pct={12} actions={actions} />
    </div>
  ),
};

export const Headers: StoryObj = {
  render: () => (
    <div className="max-w-3xl">
      <ViewHeader title="הספרייה" sub="5 שיעורים · 2 סדרות" trailing={<ToolButton label="הוסף מקישור" onPress={noop} primary />} />
      <ViewHeader title="כוזרי" sub="3 שיעורים · 62% הושלמו" />
    </div>
  ),
};

export const Buttons: StoryObj = {
  render: () => (
    <div className="flex flex-wrap gap-2">
      <ToolButton label="ראשי" onPress={noop} primary />
      <ToolButton label="רגיל" onPress={noop} />
      <ToolButton label="פעיל" onPress={noop} active />
      <ToolButton label="מחיקה" onPress={noop} danger />
    </div>
  ),
};

export const Icons: StoryObj = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {Object.keys(ICONS).map((name) => (
        <div key={name} className="flex flex-col items-center gap-1">
          <IconButton action={{ label: name, icon: name, run: noop }} />
          <span className="text-[11px] text-(--muted)">{name}</span>
        </div>
      ))}
    </div>
  ),
};

export const Progress: StoryObj = {
  render: () => (
    <div className="flex max-w-sm flex-col gap-3">
      <ProgressSliver pct={0} />
      <ProgressSliver pct={35} />
      <ProgressSliver pct={80} />
      <ProgressSliver pct={100} done />
    </div>
  ),
};

export const Empty: StoryObj = {
  render: () => (
    <div className="max-w-xl">
      <EmptyState>עדיין לא הורדת שיעורים. הדבק קישור מיוטיוב או ממניטו כדי להתחיל.</EmptyState>
    </div>
  ),
};
