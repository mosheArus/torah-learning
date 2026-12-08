// The registry supplies the title. Display it as-is, including numbered names;
// only a genuinely empty title needs a label based on the current list position.
export function lessonTitle(title: string | null | undefined, number?: number): string {
  return title?.trim() || (number ? `שיעור ${number}` : "שיעור");
}
