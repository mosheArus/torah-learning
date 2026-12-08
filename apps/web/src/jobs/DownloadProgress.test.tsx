import { afterEach, expect, test } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { JobCard } from "./JobQueue";
import { downloadStatusText, downloadProgressIndeterminate, type DownloadJob } from "./jobsStore";

afterEach(cleanup);

const base: DownloadJob = { key: "1", jobId: "1", url: "https://youtu.be/test", title: "שיעור", status: "running", progress: 0 };
function card(job: DownloadJob) {
  return <JobCard status={job.status} progress={job.progress} indeterminate={downloadProgressIndeterminate(job)} title={job.title} statusText={downloadStatusText(job)} removeLabel="בטל" onRemove={() => {}} />;
}

test("caption lookup, preparation, unknown sizes and processing do not display a misleading percentage", () => {
  const view = render(card(base));
  for (const job of [
    { ...base, status: "queued" },
    { ...base, phase: "captions" as const },
    { ...base, phase: "preparing" as const },
    { ...base, phase: "media" as const, progressKnown: false },
    { ...base, phase: "processing" as const, progress: 99, progressKnown: true },
  ]) {
    view.rerender(card(job));
    expect(screen.getByRole("progressbar").hasAttribute("aria-valuenow")).toBe(false);
    expect(downloadStatusText(job)).not.toMatch(/\d+%/);
  }
});

test("video and audio report their own measured progress; the bar disappears only when done", () => {
  const view = render(card({ ...base, phase: "media", mediaKind: "video", progressKnown: true, progress: 80 }));
  expect(screen.getByText("מוריד וידאו… 80%")).toBeTruthy();
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("80");
  view.rerender(card({ ...base, phase: "media", mediaKind: "audio", progressKnown: true, progress: 10 }));
  expect(screen.getByText("מוריד שמע… 10%")).toBeTruthy();
  expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("10");
  view.rerender(card({ ...base, status: "done", progress: 100 }));
  expect(screen.queryByRole("progressbar")).toBeNull();
  expect(screen.getByText("ירד לספרייה")).toBeTruthy();
});
