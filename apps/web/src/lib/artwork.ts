// The originals live in assets/, which is not in git. A glob (unlike a static
// import) matches nothing on a fresh clone, so the build still succeeds and the
// decorations are simply absent.
import type { CSSProperties } from "react";

const files = import.meta.glob<string>("../../../../assets/{learninig-zone,train,background}.jpeg", { eager: true, import: "default" });
const find = (name: string): string | undefined => files[`../../../../assets/${name}.jpeg`];

const studyRoom = find("learninig-zone");
const journey = find("train");
const paper = find("background");

export const artwork = { studyRoom, journey, paper };

// Shared by cards and compact lesson rows; the decorative layer never captures
// clicks or contributes generated text to the accessible lesson name.
export const paperSurfaceStyle = {
  "--paper-artwork": paper ? `url("${paper}")` : "none",
} as CSSProperties;
