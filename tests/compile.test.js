// "Does it all still compile" — the cheapest test that catches the mistakes an
// editor rename or a moved export actually produces. The server is plain JS, so
// its checks are: every file parses, every module links (which catches an import
// of an export that no longer exists). The React client's gate is tsc + vite.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { REPO } from "./helpers.js";

const run = promisify(execFile);

const SERVER_SRC = path.join(REPO, "apps/server/src");
// The React client's plain-JS shared modules (shortcuts, progress, studyclock)
// still deserve the parse check — tsc skips them with checkJs off.
const WEB_LIB = path.join(REPO, "apps/web/src/lib");
const jsFiles = (dir) => readdirSync(dir).filter((f) => f.endsWith(".js")).map((f) => path.join(dir, f));

test("every source file parses", async () => {
  const files = [...jsFiles(SERVER_SRC), ...jsFiles(WEB_LIB), ...jsFiles(path.join(REPO, "tests"))];
  assert.ok(files.length >= 12, `expected the whole tree, found ${files.length} files`);

  for (const file of files) {
    await assert.doesNotReject(
      () => run(process.execPath, ["--check", file]),
      `syntax error in ${path.relative(REPO, file)}`
    );
  }
});

test("every server module links and exports what its callers import", async () => {
  // Importing is stricter than parsing: a missing named export is a link-time
  // error, and that is the failure a refactor most often leaves behind.
  //
  // Two files are skipped, both because importing them *does* something rather
  // than defining something: server.js starts a listener, and checkRuntime.js is
  // a side-effect-only guard that can call process.exit.
  const modules = jsFiles(SERVER_SRC)
    .map((f) => path.basename(f))
    .filter((name) => !["server.js", "index.js", "checkRuntime.js"].includes(name));

  assert.ok(modules.includes("db.js") && modules.includes("library.js"), "expected the data layer modules");

  for (const name of modules) {
    const mod = await import(path.join(SERVER_SRC, name));
    assert.ok(Object.keys(mod).length > 0, `${name} exports nothing`);
  }
});

test("Hebcal is imported only by the single calendar gateway", () => {
  const directImports = jsFiles(SERVER_SRC)
    .filter((file) => path.basename(file) !== "hebcal.js")
    .filter((file) => /(?:from\s+|import\s+)["']@hebcal\//.test(readFileSync(file, "utf-8")))
    .map((file) => path.basename(file));

  assert.deepEqual(
    directImports,
    [],
    `Jewish-calendar provider bypassed apps/server/src/hebcal.js: ${directImports.join(", ")}`
  );
});

test("the server's own imports all resolve", async () => {
  // server.js cannot simply be imported — it listens. Parsing it proves the
  // syntax, but only resolving its imports proves that every function it pulls in
  // still exists, which is what breaks when a module is reorganised.
  const source = await import("node:fs").then((fs) =>
    fs.readFileSync(path.join(SERVER_SRC, "server.js"), "utf-8")
  );
  const localImports = [...source.matchAll(/^import\s+(?:{([^}]*)}|[\w*\s]+)\s+from\s+"(\.\/[^"]+)"/gm)];
  assert.ok(localImports.length >= 5, `expected server.js to import the app's modules, found ${localImports.length}`);

  for (const [, named, spec] of localImports) {
    const mod = await import(path.join(SERVER_SRC, spec));
    for (const raw of (named || "").split(",")) {
      const name = raw.trim().split(/\s+as\s+/)[0].trim();
      if (!name) continue;
      assert.ok(name in mod, `server.js imports { ${name} } from ${spec}, which does not export it`);
    }
  }
});

// The React client (apps/web): tsc --noEmit is the type gate, vite the bundle
// gate — its package "build" script runs both.
test("the web app type-checks and bundles", async () => {
  const { stdout, stderr } = await run("pnpm", ["build"], {
    cwd: path.join(REPO, "apps/web"),
    env: { ...process.env },
  });
  assert.match(stdout + stderr, /built in/, "vite did not report a successful web build");
});
