// Imported before anything that touches node:sqlite. On an older Node the import
// of node:sqlite throws ERR_UNKNOWN_BUILTIN_MODULE deep inside a module graph,
// which reads as a crash rather than as "upgrade your Node" — so the check has to
// happen in a module that runs first and says it plainly.

const MIN_MAJOR = 22;
const MIN_MINOR = 13; // node:sqlite stopped needing --experimental-sqlite in 22.13

const [major, minor] = process.versions.node.split(".").map(Number);

if (major < MIN_MAJOR || (major === MIN_MAJOR && minor < MIN_MINOR)) {
  console.error(
    [
      "",
      `This app needs Node ${MIN_MAJOR}.${MIN_MINOR} or newer — this is Node ${process.versions.node}.`,
      "The database uses the built-in node:sqlite module, which only exists from 22.13.",
      "",
      "  nvm use            # picks up the version pinned in .nvmrc",
      "  nvm install 24     # if you don't have it yet",
      "",
      "An already-open terminal keeps the Node it started with, so run this in the",
      "same shell you use for pnpm start.",
      "",
    ].join("\n")
  );
  process.exit(1);
}
