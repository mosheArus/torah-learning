// The תמלול section of הגדרות on four machines and in every state it can be
// caught in. The panel is presentational, so the stories keep the report in
// local state — toggling auto, picking a model, downloading and deleting all
// really work here, against mock hardware.

import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ViewHeader } from "../components/rows";
import { TranscriptionPanel } from "../components/TranscriptionPanel";
import {
  macM4,
  macManualLight,
  noPython,
  oldLaptop,
  rtxDownloading,
  windowsRtx3060,
  type HardwareReport,
} from "../mock/hardware";
import { Frame } from "./Frame";

const meta: Meta = { title: "Screens/Settings", parameters: { layout: "fullscreen" } };
export default meta;

function SectionLabel({ children }: { children: string }) {
  return <h2 className="mt-7 mb-1 text-[15px] font-bold">{children}</h2>;
}

function SectionNote({ children }: { children: string }) {
  return <p className="mt-0 mb-3 max-w-2xl text-[13px] leading-relaxed text-(--muted)">{children}</p>;
}

function SettingsScreen({
  initial,
  loading = false,
  error = null,
}: {
  initial: HardwareReport | null;
  loading?: boolean;
  error?: string | null;
}) {
  const [report, setReport] = useState<HardwareReport | null>(initial);

  const patchModel = (id: string, patch: (m: HardwareReport["models"][number]) => HardwareReport["models"][number]) =>
    setReport((r) => (r ? { ...r, models: r.models.map((m) => (m.id === id ? patch(m) : m)) } : r));

  return (
    <Frame current="manage">
      <ViewHeader title="הגדרות" sub="כל פעולות התחזוקה של הספרייה, במקום אחד" />
      <SectionLabel>תמלול</SectionLabel>
      <SectionNote>
        המודל שבו נוצרים התמלולים של השיעורים. האפליקציה בודקת את המחשב ובוחרת את המודל שמתאים לו.
      </SectionNote>
      <TranscriptionPanel
        report={report}
        loading={loading}
        error={error}
        busy={false}
        onRefresh={() => setReport((r) => (r ? { ...r, probedAt: Date.now() } : r))}
        onSetAuto={(auto) =>
          setReport((r) =>
            r
              ? { ...r, current: { ...r.current, auto, model: auto ? r.recommendation.model : r.current.model } }
              : r
          )
        }
        onChooseModel={(id) => setReport((r) => (r ? { ...r, current: { ...r.current, model: id } } : r))}
        onDownload={(id) => {
          patchModel(id, (m) => ({ ...m, download: { status: "running", error: null } }));
          setTimeout(
            () =>
              patchModel(id, (m) => ({
                ...m,
                cached: true,
                cachedBytes: m.sizeBytes,
                download: { status: "done", error: null },
              })),
            1600
          );
        }}
        onDelete={(id) =>
          patchModel(id, (m) => ({
            ...m,
            cached: false,
            cachedBytes: null,
            download: { status: "idle", error: null },
          }))
        }
      />
    </Frame>
  );
}

export const MacM4: StoryObj = {
  name: "Mac M4 (this machine)",
  render: () => <SettingsScreen initial={macM4} />,
};

export const WindowsRtx: StoryObj = {
  name: "Windows · RTX 3060",
  render: () => <SettingsScreen initial={windowsRtx3060} />,
};

export const OldLaptop: StoryObj = {
  name: "Old laptop · 8 GB",
  render: () => <SettingsScreen initial={oldLaptop} />,
};

export const NoPython: StoryObj = {
  name: "No Python runtime",
  render: () => <SettingsScreen initial={noPython} />,
};

export const Loading: StoryObj = {
  render: () => <SettingsScreen initial={null} loading />,
};

export const LoadFailed: StoryObj = {
  name: "Load failed",
  render: () => <SettingsScreen initial={null} error="hardware probe failed" />,
};

export const Downloading: StoryObj = {
  name: "Downloading a model",
  render: () => <SettingsScreen initial={rtxDownloading} />,
};

export const ManualChoice: StoryObj = {
  name: "Manual choice · light",
  render: () => <SettingsScreen initial={macManualLight} />,
};
