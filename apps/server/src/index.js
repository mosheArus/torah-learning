// A launcher, deliberately. The version check has to both run and be able to stop
// the process before node:sqlite is so much as resolved — and a static import
// cannot do that, because ESM links the entire module graph before it evaluates
// any of it. On Node 20 that surfaces as ERR_UNKNOWN_BUILTIN_MODULE from inside
// the loader, with no chance for our own message to be printed first.
//
// So the check runs here, and the server is pulled in dynamically afterwards.
import "./checkRuntime.js";

await import("./server.js");
