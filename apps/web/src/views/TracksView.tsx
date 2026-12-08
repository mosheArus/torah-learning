// מסלולי לימוד — the goals with their pace and health, and the 30-day history.
// Port of renderTracks.

import { ViewHeader } from "../ui/rows";
import { GoalsBlock, HistoryBars } from "../plan/PlanBlocks";
import { usePlanData } from "./PlanView";

export function TracksView() {
  usePlanData();
  return (
    <div className="p-8">
      <ViewHeader title="מסלולי לימוד" sub="יעד, קצב, ותאריך יעד אם בא לך" />
      <GoalsBlock />
      <h2 className="mt-7 mb-2 text-[15px] font-bold">30 הימים האחרונים</h2>
      <HistoryBars />
      <p className="mt-2 text-[12.5px] text-(--muted)">
        כל עמודה היא יום. בהיר = שבת או חג, מלא = עברת את היעד היומי.
      </p>
    </div>
  );
}
