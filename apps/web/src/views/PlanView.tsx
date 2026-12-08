// סדר היום — today's docket, the month calendar and the export. Port of renderPlan.

import { useEffect } from "react";
import { ViewHeader, ToolButton } from "../ui/rows";
import { notify } from "../ui/notify";
import { StatsStrip, TodayBlock, CalendarBlock, SuggestionsBlock } from "../plan/PlanBlocks";
import { planState, loadPlan, loadMonth, trackDialog, usePlan } from "../plan/planStore";

// The .ics is served as a download, so a plain navigation is all it takes —
// no fetch/blob dance.
function exportCalendar() {
  const from = planState.month?.from || new Date().toISOString().slice(0, 10);
  const to = planState.month?.to || "";
  window.location.href = `/api/schedule/export.ics?from=${from}${to ? `&to=${to}` : ""}`;
  notify("הקובץ יורד — אפשר לייבא אותו לכל יומן");
}

export function usePlanData() {
  usePlan();
  useEffect(() => {
    void loadPlan();
    if (!planState.month) {
      const d = new Date();
      void loadMonth(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`);
    }
  }, []);
}

export function PlanView() {
  usePlanData();
  return (
    <div className="p-8">
      <ViewHeader title="סדר היום" sub="מה ללמוד היום, ומה מחכה קדימה" />
      <StatsStrip />
      <TodayBlock compact />
      <h2 className="mt-7 mb-2 text-[15px] font-bold">לוח החודש</h2>
      <CalendarBlock />
      <p className="mt-2 text-[12.5px] text-(--muted)">
        ימים שעברו מציגים השלמות ושיבוצים ידניים. העתיד הוא תחזית לפי הקצב. בשבת ובחג אין שיבוץ אוטומטי, ואפשר לנעוץ שיעור ידנית.
      </p>
      <div className="mt-3 flex gap-2">
        <ToolButton label="ייצוא ליומן (ics)" onPress={exportCalendar} />
        <ToolButton label="מסלול חדש" onPress={() => void trackDialog()} />
      </div>
      <SuggestionsBlock />
    </div>
  );
}
