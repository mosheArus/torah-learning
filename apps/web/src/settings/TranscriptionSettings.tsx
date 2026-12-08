// The container behind TranscriptionPanel: one GET on mount, a 2-second poll
// while a model is downloading, and a re-fetch after every mutation — the
// server owns device/computeType, so nothing here is guessed locally.

import { useCallback, useEffect, useRef, useState } from "react";
import { confirmModal } from "../ui/dialogs";
import { attempt, notify } from "../ui/notify";
import { formatBytes } from "../lib/format";
import { TranscriptionPanel } from "./TranscriptionPanel";
import {
  deleteModel,
  fetchHardware,
  saveTranscribeSettings,
  startModelDownload,
  type HardwareReport,
} from "./hardware";

export function TranscriptionSettings() {
  const [report, setReport] = useState<HardwareReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // `quiet` is what the poll uses: it refreshes the numbers without flashing
  // the "בודק את המחשב…" state or spinning the בדוק שוב button every 2 seconds.
  const load = useCallback(async (opts?: { refresh?: boolean; quiet?: boolean }) => {
    if (!opts?.quiet) setLoading(true);
    try {
      const next = await fetchHardware(opts?.refresh ?? false);
      if (!alive.current) return;
      setReport(next);
      setError(null);
    } catch (err) {
      if (!alive.current) return;
      setError(err instanceof Error ? err.message : "שגיאה לא צפויה");
    } finally {
      if (alive.current && !opts?.quiet) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const downloading = report?.models.some((m) => m.download.status === "running") ?? false;
  useEffect(() => {
    if (!downloading) return;
    const timer = setInterval(() => void load({ quiet: true }), 2000);
    return () => clearInterval(timer);
  }, [downloading, load]);

  const mutate = async (run: () => Promise<void>, success?: string) => {
    setBusy(true);
    await attempt(async () => {
      await run();
      await load({ quiet: true });
    }, success);
    if (alive.current) setBusy(false);
  };

  const modelById = (id: string) => report?.models.find((m) => m.id === id) ?? null;

  const onSetAuto = (auto: boolean) =>
    void mutate(
      () => saveTranscribeSettings({ auto }).then(() => undefined),
      auto ? "האפליקציה תבחר את המודל לפי המחשב" : "בחירת המודל עברה אליך"
    );

  const onChooseModel = (id: string) => {
    const model = modelById(id);
    void mutate(
      () => saveTranscribeSettings({ model: id }).then(() => undefined),
      model ? `התמלול הבא ירוץ עם המודל ${model.name}` : "המודל עודכן"
    );
  };

  const onDownload = (id: string) =>
    void mutate(
      () => startModelDownload(id).then(() => undefined),
      "ההורדה התחילה — אפשר להמשיך לעבוד"
    );

  const onDelete = async (id: string) => {
    const model = modelById(id);
    if (!model) return;
    const freed = formatBytes(model.cachedBytes ?? model.sizeBytes);
    const ok = await confirmModal({
      title: "מחיקת המודל מהדיסק",
      body: (
        <>
          <p>
            המודל ״{model.name}״ (<span dir="ltr">{model.label}</span>) יימחק מהמטמון של המחשב ויפנה{" "}
            <span dir="ltr">{freed}</span>.
          </p>
          <p>אפשר להוריד אותו שוב בכל רגע — התמלול הראשון שיזדקק לו יוריד אותו מחדש.</p>
        </>
      ),
      confirmLabel: "מחק מהדיסק",
      danger: true,
    });
    if (!ok) return;
    await mutate(async () => {
      const res = await deleteModel(id);
      notify(`המודל נמחק · ${formatBytes(res.bytes)} פונו`);
    });
  };

  return (
    <TranscriptionPanel
      report={report}
      loading={loading}
      error={error}
      busy={busy}
      onRefresh={() => void load({ refresh: true })}
      onSetAuto={onSetAuto}
      onChooseModel={onChooseModel}
      onDownload={onDownload}
      onDelete={onDelete}
    />
  );
}
