// Stops a stale server still listening on the app port, so `pnpm start` does not
// die with EADDRINUSE. Works on macOS, Linux and Windows.
import { execSync } from "node:child_process";

const PORT = 8765;
const win = process.platform === "win32";

try {
  const out = execSync(win ? "netstat -ano -p tcp" : `lsof -ti tcp:${PORT} -sTCP:LISTEN`, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const pids = win
    ? out
        .split("\n")
        .map((line) => line.trim().split(/\s+/))
        .filter((c) => c[1]?.endsWith(`:${PORT}`) && c[3] === "LISTENING")
        .map((c) => c[4])
    : out.split("\n");
  for (const pid of new Set(pids.map(Number).filter(Boolean))) process.kill(pid);
} catch {
  // Nothing is listening, or the lookup tool is missing: let the server try.
}
