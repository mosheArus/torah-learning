// Whole screens composed from the primitives on mock data. These are the
// canvases for the redesign: change tokens/components and watch them here.

import type { Meta, StoryObj } from "@storybook/react-vite";
import { Flame } from "lucide-react";
import { SeriesCard, LessonRow, ViewHeader, ToolButton, EmptyState } from "../components/rows";
import { IconButton } from "../components/icons";
import { series, today, stats, notes } from "../mock/data";
import { Frame } from "./Frame";

const meta: Meta = { title: "Screens", parameters: { layout: "fullscreen" } };
export default meta;

const noop = () => {};

function StatCard({ value, unit, label, hint, ring, flame }: {
  value: string; unit?: string; label: string; hint?: string; ring?: number | null; flame?: boolean;
}) {
  return (
    <div className="flex-1 rounded-(--radius) border border-(--border) bg-(--surface) p-5">
      <div className="flex items-baseline gap-1.5">
        {flame && <Flame size={20} strokeWidth={1.75} aria-hidden="true" className="text-(--flame)" />}
        <span className="text-2xl font-bold">{value}</span>
        {unit && <span className="text-[13px] text-(--muted)">{unit}</span>}
      </div>
      <div className="mt-1 text-[13px] font-medium">{label}</div>
      {hint && <div className="mt-0.5 text-[13px] text-(--muted)">{hint}</div>}
      {ring != null && (
        <div className="mt-3 h-[5px] overflow-hidden rounded-full bg-(--progress-track)">
          <div className="h-full rounded-full bg-(--progress-fill)" style={{ width: `${ring}%` }} />
        </div>
      )}
    </div>
  );
}

const rowActions = (
  <>
    <IconButton action={{ label: "סמן כהושלם", icon: "check", run: noop }} />
    <IconButton action={{ label: "דחה למחר", icon: "hide", run: noop }} />
  </>
);

export const Home: StoryObj = {
  render: () => (
    <Frame current="home">
      <ViewHeader title="בית" sub="יום שני, ט״ו באלול תשפ״ו" />
      <div className="mb-8 flex gap-4">
        <StatCard value={String(stats.streak)} unit="ימים" label="רצף לימוד" hint={`השיא שלך: ${stats.bestStreak}`} flame />
        <StatCard value={String(stats.todayMinutes)} unit="דק׳" label="היום" hint={`עוד ${stats.goalMinutes - stats.todayMinutes} דק׳ ליעד היומי`} ring={Math.round((stats.todayMinutes / stats.goalMinutes) * 100)} />
        <StatCard value={String(stats.weekDone)} unit={`מתוך ${stats.weekQuota} שיעורים`} label="השבוע" hint={`${stats.weekMinutes} דק׳ של לימוד`} ring={Math.round((stats.weekDone / stats.weekQuota) * 100)} />
      </div>

      <h2 className="mb-3 text-[16px] font-semibold">להיום</h2>
      <div className="mb-8">
        {today.map((t) => (
          <LessonRow key={t.title} title={t.title} onOpen={noop} pct={t.pct} statusText={`${t.track} · ${t.minutes} דק׳`} actions={rowActions} />
        ))}
      </div>

      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[16px] font-semibold">להמשיך מאיפה שעצרת</h2>
        <ToolButton label="לכל הספרייה" onPress={noop} />
      </div>
      <div className="mb-8">
        {series[0].lessons.filter((l) => l.pct > 0 && !l.done).map((l) => (
          <LessonRow key={l.title} title={l.title} onOpen={noop} pct={l.pct} statusText={l.status} actions={rowActions} />
        ))}
      </div>

      <h2 className="mb-3 text-[16px] font-semibold">הספרייה</h2>
      <div className="grid grid-cols-4 gap-4">
        {series.map((s) => (
          <SeriesCard key={s.title} icon={s.icon} title={s.title} count={s.count} pct={s.pct} done={s.done} onOpen={noop} />
        ))}
      </div>
    </Frame>
  ),
};

export const SeriesLessons: StoryObj = {
  name: "Series lessons",
  render: () => (
    <Frame current="videos">
      <ViewHeader
        title={series[0].title}
        sub={series[0].count}
        trailing={
          <div className="flex gap-2">
            <ToolButton label="נגן הכל" onPress={noop} primary />
            <ToolButton label="תמלל הכל" onPress={noop} />
            <ToolButton label="בחר סדרות" onPress={noop} />
          </div>
        }
      />
      <div className="max-w-3xl">
        {series[0].lessons.map((l) => (
          <LessonRow key={l.title} title={l.title} onOpen={noop} pct={l.pct} done={l.done} statusText={l.status}
            actions={
              <>
                <IconButton action={{ label: "סמן כהושלם", icon: "check", run: noop }} />
                <IconButton action={{ label: "תמלול", icon: "caption", run: noop }} />
                <IconButton action={{ label: "הוסף לפלייליסט", icon: "playlistAdd", run: noop }} />
                <IconButton action={{ label: "שנה שם", icon: "pencil", run: noop }} />
                <IconButton action={{ label: "מחק", icon: "trash", run: noop, danger: true }} />
              </>
            }
          />
        ))}
      </div>
    </Frame>
  ),
};

export const Notebook: StoryObj = {
  render: () => (
    <Frame current="notes">
      <ViewHeader title="המחברת" sub={`${notes.length} הערות · 2 שיעורים`} />
      <div className="flex max-w-3xl flex-col gap-3">
        {notes.map((n, i) => (
          <div key={i} className="rounded-(--radius) border border-(--border) bg-(--surface) p-4">
            <div className="mb-1 flex items-center gap-2 text-[12.5px] text-(--muted)">
              <span className="font-medium text-(--progress-fill)">{n.at}</span>
              <span>{n.lesson}</span>
            </div>
            <p className="text-[14.5px] leading-relaxed">{n.text}</p>
          </div>
        ))}
      </div>
    </Frame>
  ),
};

export const EmptyLibrary: StoryObj = {
  name: "Empty library",
  render: () => (
    <Frame current="videos">
      <ViewHeader title="הספרייה" trailing={<ToolButton label="הוסף מקישור" onPress={noop} primary />} />
      <div className="max-w-xl">
        <EmptyState>עדיין לא הורדת שיעורים. הדבק קישור מיוטיוב או ממניטו כדי להתחיל.</EmptyState>
      </div>
    </Frame>
  ),
};
