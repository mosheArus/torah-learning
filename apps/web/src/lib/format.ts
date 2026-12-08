// Formatting helpers carried over from the vanilla client, unchanged behavior.

export function formatBytes(n: number): string {
  if (!n) return "0";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  const value = n / Math.pow(1024, i);
  return `${value >= 10 || i === 0 ? Math.round(value) : value.toFixed(1)} ${units[i]}`;
}

export function formatDate(ts?: number): string {
  if (!ts) return "";
  return new Date(ts).toLocaleDateString("he-IL", { day: "numeric", month: "short", year: "numeric" });
}
